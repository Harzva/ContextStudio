use super::*;
use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(0);
struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let p = std::env::temp_dir().join(format!("ctx-scan-test-{}-{id}", std::process::id()));
        fs::create_dir(&p).unwrap();
        fs::create_dir(p.join("logs")).unwrap();
        Self(p)
    }
    fn scan(&self, reports: &[&str], verify: &str) -> Value {
        run(json!({"v":1,"cacheDir":self.0.join("cache"),"roots":[self.0.join("logs")],"reports":reports,"verify":verify})).unwrap()
    }
    fn path(&self) -> PathBuf {
        self.0.join("logs/a.jsonl")
    }
    fn append(&self, row: &Value) {
        writeln!(
            fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(self.path())
                .unwrap(),
            "{row}"
        )
        .unwrap();
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn claude(text: &str) -> Value {
    json!({"type":"user","sessionId":"abc","cwd":"/project","message":{"role":"user","content":text}})
}
#[test]
fn shared_reports_and_verified_append() {
    let f = Fixture::new();
    f.append(&claude("a real private prompt"));
    f.append(&json!({"type":"user","sessionId":"abc","message":{"role":"user","content":[{"type":"tool_result","content":"private tool output"}]}}));
    f.append(&json!({"type":"user","sessionId":"abc","isSidechain":true,"message":{"role":"user","content":"delegated job"}}));
    let cold = f.scan(&["discovery"], "stat");
    assert_eq!(cold["sessions"][0]["userCount"], 1);
    assert!(cold["sessions"][0].get("inputs").is_none());
    let data = fs::read(f.0.join("cache").join(DIR).join("index.sqlite")).unwrap();
    assert!(!data.windows(13).any(|v| v == b"private prompt"));
    let all = f.scan(&REPORTS, "stat");
    assert_eq!(cold["snapshot"], all["snapshot"]);
    assert_eq!(
        all["sessions"][0]["inputs"][0]["text"],
        "a real private prompt"
    );
    assert_eq!(all["stats"]["filesRead"], 1);
    let warm = f.scan(&["personal"], "stat");
    assert_eq!(warm["stats"]["bytesRead"], 0);
    let validated = f.scan(&["profile"], "digest");
    assert!(validated["stats"]["bytesRead"].as_u64().unwrap() > 0);
    assert_eq!(validated["stats"]["bytesParsed"], 0);
    assert!(validated["sessions"][0].get("inputs").is_none());
    f.append(&claude("another"));
    let changed = f.scan(&["personal"], "stat");
    assert_eq!(changed["stats"]["filesAppended"], 1);
    assert_eq!(
        changed["sessions"][0]["inputs"].as_array().unwrap().len(),
        2
    );
    assert!(
        changed["stats"]["bytesParsed"].as_u64().unwrap()
            < changed["stats"]["bytesRead"].as_u64().unwrap()
    );
    let rewritten = fs::read_to_string(f.path())
        .unwrap()
        .replace("a real private prompt", "a fake private prompt");
    fs::write(f.path(), rewritten).unwrap();
    f.append(&claude("third"));
    let changed = f.scan(&["personal"], "stat");
    assert_eq!(changed["stats"]["filesAppended"], 0);
    assert_eq!(
        changed["sessions"][0]["inputs"][0]["text"],
        "a fake private prompt"
    );
    fs::remove_file(f.path()).unwrap();
    assert!(f.scan(&["personal"], "stat")["sessions"]
        .as_array()
        .unwrap()
        .is_empty());
}

#[test]
fn scope_private_and_partial_tail() {
    let f = Fixture::new();
    let data = claude("accepted").to_string();
    fs::write(f.path(), &data[..data.len() - 1]).unwrap();
    let first = f.scan(&["personal"], "stat");
    assert!(first["sessions"].as_array().unwrap().is_empty());
    write!(
        fs::OpenOptions::new().append(true).open(f.path()).unwrap(),
        "}}"
    )
    .unwrap();
    assert_eq!(f.scan(&["personal"], "stat")["sessions"][0]["userCount"], 1);
    let other = f.0.join("logs2");
    fs::create_dir(&other).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(f.path(), other.join("link.jsonl")).unwrap();
    let scoped =
        run(json!({"v":1,"cacheDir":f.0.join("cache"),"roots":[other],"reports":["personal"]}))
            .unwrap();
    assert_eq!(scoped["stats"]["filesSeen"], 0);
    assert!(scoped["sessions"].as_array().unwrap().is_empty());
}

#[test]
fn codex_transport_duplicates_and_late_delegation() {
    let f = Fixture::new();
    f.append(&json!({"type":"session_meta","payload":{"id":"S","cwd":"/codex"}}));
    f.append(&json!({"type":"turn_context","payload":{"turn_id":"1"}}));
    f.append(&json!({"type":"response_item","payload":{"role":"user","type":"message","content":[{"type":"input_text","text":"human"}]}}));
    f.append(&json!({"type":"event_msg","payload":{"type":"user_message","message":"human"}}));
    f.append(&json!({"type":"event_msg","payload":{"type":"user_message","message":"<subagent_notification>internal</subagent_notification>"}}));
    f.append(&json!({"type":"event_msg","payload":{"type":"user_message","message":"hidden","turn_id":"2"}}));
    f.append(
        &json!({"type":"turn_attribution","payload":{"turn_id":"2","parent_turn_id":"parent"}}),
    );
    f.append(&json!({"type":"response_item","payload":{"type":"function_call"}}));
    let session = &f.scan(&["wrapped"], "digest")["sessions"][0];
    assert_eq!(session["id"], "S");
    assert_eq!(session["cwd"], "/codex");
    assert_eq!(session["userCount"], 1);
    assert_eq!(session["inputs"][0]["text"], "human");
    assert_eq!(session["toolCount"], 1);
    f.append(&json!({"type":"session_meta","payload":{"id":"S","source":{"subagent":"review"}}}));
    assert_eq!(f.scan(&["wrapped"], "stat")["sessions"][0]["userCount"], 0);
}

#[test]
fn reject_cache_inside_authorized_roots_before_creation() {
    let f = Fixture::new();
    let logs = f.0.join("logs");
    let check = |cache: PathBuf| {
        let err = run(json!({"v":1,"roots":[logs],"cacheDir":cache})).unwrap_err();
        assert!(err.contains("outside the selected log roots"), "{err}");
    };
    check(logs.clone());
    check(logs.join("would-create/deep"));
    assert!(!logs.join("would-create").exists());
    assert!(!logs.join(DIR).exists());
    #[cfg(unix)]
    {
        let alias = f.0.join("alias");
        std::os::unix::fs::symlink(&logs, &alias).unwrap();
        check(alias.join("via-symlink"));
        assert!(!logs.join("via-symlink").exists());
    }
}

#[test]
fn incremental_projection_applies_additions_edits_removals_and_resets() {
    let f = Fixture::new();
    let root = f.0.join("logs");
    let scan = |root: &Path, reports: &[&str], since: Option<&str>, verify: &str| {
        let delta = since.map_or(json!({}), |s| json!({"since":s}));
        run(json!({"v":1,"roots":[root],"cacheDir":f.0.join("cache"),"reports":reports,"delta":delta,"verify":verify})).unwrap()
    };
    for i in 0..10 {
        fs::write(
            root.join(format!("{i}.jsonl")),
            format!("{}\n", claude("before")),
        )
        .unwrap();
    }
    let full = scan(&root, &["wrapped"], None, "stat");
    assert_eq!(full["delta"]["mode"], "full");
    assert_eq!(full["sessions"].as_array().unwrap().len(), 10);
    let c1 = full["delta"]["cursor"].as_str().unwrap();
    let unchanged = scan(&root, &["wrapped"], Some(c1), "stat");
    assert_eq!(unchanged["delta"]["mode"], "delta");
    assert_eq!(unchanged["delta"]["cursor"], c1);
    assert!(unchanged["sessions"].as_array().unwrap().is_empty());
    assert_eq!(unchanged["stats"]["bytesRead"], 0);
    let checked = scan(&root, &["wrapped"], Some(c1), "digest");
    assert_eq!(checked["stats"]["bytesParsed"], 0);
    assert!(checked["stats"]["bytesRead"].as_u64().unwrap() > 0);
    for i in 0..5 {
        fs::write(
            root.join(format!("{i}.jsonl")),
            format!("{}\n", claude("edited")),
        )
        .unwrap();
    }
    let changed = scan(&root, &["wrapped"], Some(c1), "stat");
    assert_eq!(changed["delta"]["mode"], "delta");
    assert_eq!(changed["sessions"].as_array().unwrap().len(), 5);
    assert_eq!(changed["stats"]["filesReused"], 5);
    let c2 = changed["delta"]["cursor"].as_str().unwrap();
    assert_ne!(c2, c1);
    // A second reader holding the old snapshot must replace its complete map.
    assert_eq!(
        scan(&root, &["wrapped"], Some(c1), "stat")["delta"]["mode"],
        "full"
    );
    fs::remove_file(root.join("0.jsonl")).unwrap();
    fs::write(root.join("1.jsonl"), "{}\n").unwrap();
    fs::write(root.join("10.jsonl"), format!("{}\n", claude("new"))).unwrap();
    let patched = scan(&root, &["wrapped"], Some(c2), "stat");
    let canonical = root.canonicalize().unwrap();
    assert_eq!(
        patched["delta"]["removed"],
        json!([canonical.join("0.jsonl"), canonical.join("1.jsonl")])
    );
    assert_eq!(patched["sessions"].as_array().unwrap().len(), 1);
    assert_eq!(patched["sessions"][0]["inputs"][0]["text"], "new");
    let other = f.0.join("other");
    fs::create_dir(&other).unwrap();
    let c3 = patched["delta"]["cursor"].as_str().unwrap();
    let swapped = scan(&other, &["wrapped"], Some(c3), "stat");
    assert_eq!(swapped["delta"]["mode"], "full");
    assert!(swapped["sessions"].as_array().unwrap().is_empty());
    let meta = scan(&root, &["discovery"], Some(c3), "stat");
    assert_eq!(meta["delta"]["mode"], "full");
    assert!(meta["sessions"][0].get("inputs").is_none());
    let deep = scan(
        &root,
        &["wrapped"],
        meta["delta"]["cursor"].as_str(),
        "stat",
    );
    assert_eq!(deep["delta"]["mode"], "full");
    assert!(deep["sessions"][0]["inputs"].is_array());
    assert!(f.scan(&["wrapped"], "stat").get("delta").is_none());
}

#[test]
fn unchanged_delta_uses_manifest_without_loading_raw_payload() {
    let f = Fixture::new();
    f.append(&claude("sensitive text does not belong in the manifest"));
    let mut req = json!({"v":1,"roots":[f.0.join("logs")],"cacheDir":f.0.join("cache"),"reports":["personal"],"delta":{}});
    let first = run(req.clone()).unwrap();
    let db = Connection::open(f.0.join("cache").join(DIR).join("index.sqlite")).unwrap();
    let manifest: Vec<u8> = db
        .query_row("SELECT manifest FROM delta_scopes", [], |r| r.get(0))
        .unwrap();
    assert!(!String::from_utf8(manifest)
        .unwrap()
        .contains("sensitive text"));
    // Poison the cached event payload; unchanged patch paths must not read it.
    db.execute("UPDATE entries SET payload=x'ff'", []).unwrap();
    req["delta"] = json!({"since":first["delta"]["cursor"]});
    for verify in ["stat", "digest"] {
        req["verify"] = json!(verify);
        let result = run(req.clone()).unwrap();
        assert_eq!(result["delta"]["mode"], "delta");
        assert!(result["sessions"].as_array().unwrap().is_empty());
    }
}
