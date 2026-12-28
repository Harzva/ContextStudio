# Requires a disposable GitHub-hosted Windows x64 runner, pwsh and setup-node.
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $ReleaseDir,
    [Parameter(Mandatory)] [string] $Report
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or
    $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_ARCH -ne 'X64') {
    throw 'Refusing account creation outside a disposable GitHub-hosted Windows x64 job.'
}

# Run under a real standard-user token. Do not pre-create or adjust the ACL of
# the state directory. This specifically tests the default per-user location.
$probe = {
    param($ExpectedSid, $Marker, $OtherMarker, $OtherProfile)
    $ErrorActionPreference = 'Stop'
    $result = [ordered]@{ stage = 'identity'; ok = $false }
    try {
        $id = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = [Security.Principal.WindowsPrincipal]::new($id)
        if ($id.User.Value -ne $ExpectedSid -or $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
            throw 'Wrong security context'
        }
        $profileDir = [Environment]::GetFolderPath('UserProfile')
        $localDir = [Environment]::GetFolderPath('LocalApplicationData')
        if ((Split-Path $profileDir -Leaf) -ne [Environment]::UserName -or $localDir -ne "$profileDir\AppData\Local") {
            throw 'Unexpected Windows profile'
        }
        $env:USERPROFILE = $profileDir
        $env:LOCALAPPDATA = $localDir
        $env:TEMP = $env:TMP = "$localDir\Temp"
        $state = "$localDir\ContextStudio"
        $cli = "$PSScriptRoot\node_modules\contextstudio\bin\contextstudio.mjs"
        $node = "$PSScriptRoot\node.exe"
        function Invoke-Studio {
            $output = & $node $cli @args
            if ($LASTEXITCODE -ne 0) { throw 'CLI failed' }
            return ($output -join "`n" | ConvertFrom-Json)
        }
        $files = @('grants.json', 'view.sqlite', 'kernel\contextstudio-index-v1\index.sqlite')
        if (!$OtherProfile) {
            $result.stage = 'empty profile'
            $initial = Invoke-Studio status
            if ($initial.home -ne $state -or $initial.indexed -or $initial.sources.Count) { throw 'Unexpected state' }
            $result.stage = 'synthetic scan'
            $logs = "$profileDir\synthetic"
            New-Item -Type Directory -Path $logs | Out-Null
            $fixture = [IO.File]::ReadAllText("$PSScriptRoot\fixture.jsonl").Replace('authentication', $Marker)
            [IO.File]::WriteAllText("$logs\synthetic.jsonl", $fixture)
            Invoke-Studio source add $logs --content | Out-Null
            if ((Invoke-Studio scan).sessions -ne 1) { throw 'Scan failed' }
            $result.stage = 'owner read and write'
            foreach ($name in $files) {
                $handle = [IO.File]::Open("$state\$name", 'Open', 'ReadWrite', 'None')
                $handle.Dispose()
            }
            $result.ownerReadWrite = $files.Count
        } else {
            $result.stage = 'peer ACL'
            $peer = "$OtherProfile\AppData\Local\ContextStudio"
            if ($peer -eq $state) { throw 'Profiles overlap' }
            $result.denied = @()
            foreach ($name in $files) {
                foreach ($mode in 'Read', 'Write') {
                    $result.stage = "$mode $name"
                    try {
                        $handle = [IO.File]::Open("$peer\$name", 'Open', $mode, 'ReadWrite')
                        $handle.Dispose()
                        throw 'Unexpected peer access'
                    } catch [UnauthorizedAccessException] {
                        $result.denied += "$mode $name"
                    }
                }
            }
            $result.stage = 'create in peer directory'
            try {
                $handle = [IO.File]::Open("$peer\acl-test", 'CreateNew', 'Write', 'None')
                $handle.Dispose()
                throw 'Unexpected peer creation'
            } catch [UnauthorizedAccessException] {
                $result.denied += 'create'
            }
            $result.stage = 'peer CLI'
            # Windows PowerShell 5.1 turns redirected stderr into ErrorRecord values.
            $ErrorActionPreference = 'Continue'
            $peerOutput = & $node $cli --home $peer status 2>&1
            $ErrorActionPreference = 'Stop'
            if ($LASTEXITCODE -ne 1 -or ($peerOutput -join ' ') -notmatch 'EACCES|EPERM') {
                throw 'Expected access denial for peer status'
            }
            $result.denied += 'CLI status'
        }
        $result.stage = 'own search and peer exclusion'
        if ((Invoke-Studio search $Marker --content).inputs.Count -ne 1 -or
            (Invoke-Studio search $OtherMarker --content).inputs.Count -ne 0) { throw 'Search mismatch' }
        $result.stage = 'complete'
        $result.ok = $true
    } catch {
        $result.failure = $_.Exception.GetBaseException().GetType().Name
        $result.line = $_.InvocationInfo.ScriptLineNumber
    }
    $result | ConvertTo-Json -Compress
    if (!$result.ok) { exit 1 }
    exit 0
}

function Invoke-Probe($Account, $Other, $Phase) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    $info.WorkingDirectory = $stage
    $info.UseShellExecute = $false
    $info.LoadUserProfile = $true
    $info.Domain = $env:COMPUTERNAME
    $info.UserName = $Account.user.Name
    $info.Password = $Account.password
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.Arguments = "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File `"$stage\probe.ps1`" $($Account.user.SID) $($Account.marker) $($Other.marker)"
    if ($Phase -eq 'cross') {
        $info.Arguments += ' "' + $Other.profile + '"'
    }
    $child = [Diagnostics.Process]::Start($info)
    try {
        $out = $child.StandardOutput.ReadToEndAsync()
        $err = $child.StandardError.ReadToEndAsync()
        if (!$child.WaitForExit(90000)) { $child.Kill($true); throw 'Probe timed out' }
        $row = $out.Result | ConvertFrom-Json
        $evidence.checks["$($Account.marker)-$Phase"] = $row
        if ($child.ExitCode -ne 0 -or $row.ok -ne $true) { throw 'Account probe failed' }
    } finally {
        $child.Dispose()
    }
}

$stage = Join-Path $env:ProgramData ('ContextStudio-QA-' + [guid]::NewGuid().ToString('N'))
$accounts = @()
$evidence = [ordered]@{
    commit = $env:GITHUB_SHA
    run = $env:GITHUB_RUN_ID
    os = [Environment]::OSVersion.VersionString
    packages = [ordered]@{}
    authenticode = 'unchecked'
    signatureGate = 'NO-GO'
    acl = 'INCOMPLETE'
    checks = [ordered]@{}
    cleanup = $true
}
try {
    $phase = 'offline install'
    $packs = foreach ($filename in 'contextstudio-0.2.0-alpha.15.tgz', 'contextstudio-kernel-0.1.1.tgz', 'contextstudio-kernel-win32-x64-0.1.1.tgz') {
        $file = (Resolve-Path -LiteralPath (Join-Path $ReleaseDir $filename)).Path
        $evidence.packages[$filename] = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
        $file
    }
    New-Item -Type Directory -Path $stage | Out-Null
    Copy-Item (Get-Command node.exe).Source "$stage\node.exe"
    Copy-Item "$PSScriptRoot\..\fixtures\synthetic-codex.jsonl" "$stage\fixture.jsonl"
    Set-Content -LiteralPath "$stage\probe.ps1" -Value $probe.ToString() -Encoding ascii
    Set-Content -LiteralPath "$stage\package.json" -Value '{"private":true,"name":"acl-consumer","version":"1.0.0"}'
    Push-Location $stage
    try {
        npm.cmd install --offline --ignore-scripts --no-audit --no-fund --cache "$stage\cache" @packs | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Offline installation failed' }
    } finally { Pop-Location }

    $phase = 'installed kernel digest'
    $native = "$stage\node_modules\contextstudio-kernel-win32-x64"
    $exe = "$native\bin\contextstudio-kernel.exe"
    $manifest = Get-Content -LiteralPath "$native\package.json" -Raw | ConvertFrom-Json
    $evidence.kernelSha256 = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($evidence.kernelSha256 -ne $manifest.kernelSha256) { throw 'Installed binary mismatch' }
    try {
        $evidence.authenticode = (Get-AuthenticodeSignature -LiteralPath $exe).Status.ToString()
        if ($evidence.authenticode -eq 'Valid') { $evidence.signatureGate = 'verify publisher identity' }
    } catch { $evidence.authenticode = 'check failed' }

    $phase = 'create ephemeral accounts'
    $users = Get-LocalGroup -SID 'S-1-5-32-545'
    foreach ($marker in 'orchard', 'summit') {
        $name = 'csqa' + [guid]::NewGuid().ToString('N').Substring(0,12)
        $password = [Security.SecureString]::new()
        foreach ($ch in ('Aa7!' + [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))).ToCharArray()) {
            $password.AppendChar($ch)
        }
        $password.MakeReadOnly()
        $user = New-LocalUser -Name $name -Password $password -AccountExpires (Get-Date).AddHours(1)
        $accounts += @{ user = $user; password = $password; marker = $marker }
        if ($user.SID.Value -notin (Get-LocalGroupMember -Group $users).SID.Value) {
            Add-LocalGroupMember -Group $users -Member $user
        }
    }
    foreach ($mode in 'owner', 'cross') {
        foreach ($i in 0,1) {
            $phase = "$mode $i"
            $account = $accounts[$i]
            Invoke-Probe $account ($accounts[1 - $i]) $mode
            if ($mode -eq 'owner') {
                $account.profile = (Get-CimInstance Win32_UserProfile -Filter "SID='$($account.user.SID)'").LocalPath
                if (!$account.profile -or (Split-Path $account.profile -Leaf) -ne $account.user.Name) { throw 'Missing profile' }
            }
        }
    }
    $evidence.acl = 'PASS'
} catch {
    $evidence.failure = @{ phase = $phase; type = $_.Exception.GetBaseException().GetType().Name; line = $_.InvocationInfo.ScriptLineNumber }
    $evidence.acl = 'FAIL'
} finally {
    foreach ($account in $accounts) {
        $account.password.Dispose()
        try {
            # Clean only profiles belonging to the SIDs created by this run.
            for ($n = 0; $n -lt 10; $n++) {
                $p = Get-CimInstance Win32_UserProfile -Filter "SID='$($account.user.SID)'"
                if (!$p -or !$p.Loaded) { break }
                Start-Sleep -Seconds 1
            }
            if ($p) {
                if ($p.Special -or $p.Loaded -or (Split-Path $p.LocalPath -Leaf) -ne $account.user.Name) {
                    throw 'Unexpected profile during cleanup'
                }
                Remove-CimInstance -InputObject $p
            }
        } catch { $evidence.cleanup = $false }
        try { Remove-LocalUser -SID $account.user.SID } catch { $evidence.cleanup = $false }
    }
    try {
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    } catch { $evidence.cleanup = $false }
    $evidence | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $Report -Encoding utf8
    Write-Host "Default-profile ACL $($evidence.acl), Authenticode $($evidence.authenticode), signature gate $($evidence.signatureGate), cleanup $($evidence.cleanup)"
}
if ($evidence.acl -ne 'PASS' -or !$evidence.cleanup) { throw 'Windows acceptance failed. See the sanitized JSON report.' }
