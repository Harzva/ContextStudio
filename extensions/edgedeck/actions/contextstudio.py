#!/usr/bin/env python3
"""Only query existing grants through the installed CLI; never scan or authorize logs."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

def main():
    cli = os.environ.get("CONTEXTSTUDIO_CLI") or shutil.which("contextstudio")
    if not cli or not Path(cli).is_absolute():
        return {"badge":"未安装","tone":"warning","summary":"请先安装 ContextStudio CLI。","ok":False}
    action = sys.argv[1] if len(sys.argv) > 1 else "status"
    raw = os.environ.get("EDGEDECK_EXT_PARAMS_JSON") or os.environ.get("HARVIS_EXT_PARAMS_JSON") or "{}"
    params = json.loads(raw)
    if not isinstance(params, dict):
        raise ValueError("Invalid parameters")
    if action == "status":
        args = ["report"]
    elif action in ("search", "pack"):
        q = params.get("query")
        if not isinstance(q, str) or not q.strip() or len(q)>1000:
            raise ValueError("请输入 1–1000 字符查询")
        # '--' ends option parsing so query text cannot inject CLI flags.
        args = [action, "--", q]
    else:
        raise ValueError("Unknown action")
    run = subprocess.run([cli,*args], capture_output=True, text=True, timeout=8, check=False)
    if run.returncode:
        return {"ok":False,"badge":"待配置","tone":"warning","summary":"请在 ContextStudio 工作台授权来源并扫描。"}
    data = json.loads(run.stdout)
    if action=="status":
        return {"ok":True,"badge":"就绪","tone":"ok","summary":"使用已授权的本地索引，不读取原话。","metrics":[{"label":"会话","value":str(data["sessions"]["n"])},{"label":"已列出工程","value":str(len(data["projects"]))}]}
    return {"ok":True,"result":data}

if __name__=="__main__":
    try:
        print(json.dumps(main(),ensure_ascii=False))
    except (ValueError, OSError, subprocess.SubprocessError):
        print(json.dumps({"ok":False,"badge":"异常","tone":"warning","summary":"无法查询本地索引，请检查 CLI 配置。"},ensure_ascii=False))
