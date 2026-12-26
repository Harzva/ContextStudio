use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Default, Serialize, Deserialize)]
pub struct Session {
    source: Option<String>,
    id: Option<String>,
    cwd: Option<String>,
    first: Option<String>,
    last: Option<String>,
    assistants: u64,
    tools: u64,
    turn: Option<String>,
    child: bool,
    delegated: HashSet<String>,
    users: Vec<Input>,
    pub invalid: u64,
}

#[derive(Serialize, Deserialize)]
struct Input {
    kind: Kind,
    turn: Option<String>,
    key: String,
    offset: u64,
    timestamp: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
}

#[derive(PartialEq, Eq, Serialize, Deserialize, Copy, Clone)]
enum Kind {
    Event,
    Response,
    Claude,
}

fn field<'a>(row: &'a Value, names: &[&str]) -> Option<&'a str> {
    names
        .iter()
        .find_map(|key| row[key].as_str().filter(|s| !s.is_empty()))
}

fn delegated(row: &Value) -> bool {
    field(
        row,
        &[
            "parent_turn_id",
            "parentTurnId",
            "parent_thread_id",
            "parentThreadId",
            "agent_role",
        ],
    )
    .is_some()
        || field(&row["turnAttribution"], &["parent_turn_id", "parentTurnId"]).is_some()
        || row["origin"] == "agent"
}

fn child_source(source: &Value) -> bool {
    if let Some(s) = source.as_str() {
        if matches!(s, "exec" | "subagent") {
            return true;
        }
        return s.starts_with('{')
            && serde_json::from_str::<Value>(s).is_ok_and(|v| child_source(&v));
    }
    ["subagent", "exec", "parent_thread_id"]
        .iter()
        .any(|k| !source[k].is_null())
}

fn extract_text(content: &Value) -> Option<Cow<'_, str>> {
    if let Some(s) = content.as_str() {
        return Some(Cow::Borrowed(s));
    }
    let blocks = content.as_array()?;
    if blocks
        .iter()
        .any(|b| b["type"] == "tool_result" || b["type"] == "function_result")
    {
        return None;
    }
    let mut texts = blocks
        .iter()
        .filter(|b| matches!(b["type"].as_str(), Some("text" | "input_text")))
        .filter_map(|b| b["text"].as_str());
    // Borrow single text blocks, including very large prompts, until the
    // decision to retain input text has been made.
    let mut raw = Cow::Borrowed(texts.next()?);
    for text in texts {
        raw.to_mut().push('\n');
        raw.to_mut().push_str(text);
    }
    Some(raw)
}

fn clean_input(raw: &str) -> Option<&str> {
    let mut s = raw.trim();
    // Clients sometimes prepend runtime context to an otherwise valid prompt.
    for _ in 0..8 {
        let Some(tag) = [
            "environment_context",
            "system-reminder",
            "ide_opened_file",
            "ide_selection",
            "app-context",
        ]
        .into_iter()
        .find(|t| s.starts_with(&format!("<{t}>"))) else {
            break;
        };
        s = s.split_once(&format!("</{tag}>"))?.1.trim_start();
    }
    if let Some(inner) = s
        .strip_prefix("<user_query>")
        .and_then(|t| t.strip_suffix("</user_query>"))
    {
        s = inner.trim();
    }
    if s.is_empty()
        || [
            "<subagent_notification",
            "<subagent_message",
            "<command-name>",
            "<command-message>",
            "<local-command",
            "<system-reminder",
            "<environment_context",
            "<instructions>",
            "<INSTRUCTIONS>",
            "# AGENTS.md instructions",
            "<skill>",
            "<skills_instructions>",
            "<task-notification",
            "<teammate-message",
            "You are a sub-agent",
            "You are a newly spawned",
            "Message Type: NEW_TASK",
            "Message Type: MESSAGE",
            "This session is being continued from a previous conversation",
            "This is the context summary",
            "你是OpenBot已批准监督任务的独立执行者",
        ]
        .iter()
        .any(|p| s.starts_with(p))
    {
        return None;
    }
    Some(s)
}

impl Session {
    pub fn from_path(path: &Path) -> Self {
        Self {
            child: path.components().any(|c| c.as_os_str() == "subagents")
                || path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("agent-")),
            ..Self::default()
        }
    }
    fn add(
        &mut self,
        row: &Value,
        content: &Value,
        turn: Option<String>,
        kind: Kind,
        offset: u64,
        full: bool,
    ) {
        if self.child || turn.as_ref().is_some_and(|t| self.delegated.contains(t)) {
            return;
        }
        let Some(raw) = extract_text(content) else {
            return;
        };
        let Some(text) = clean_input(&raw) else {
            return;
        };
        let key = if turn.is_none() && kind != Kind::Claude {
            format!("{:x}", Sha256::digest(text.as_bytes()))
        } else {
            String::new()
        };
        self.users.push(Input {
            kind,
            turn,
            key,
            offset,
            timestamp: field(row, &["timestamp"]).map(str::to_owned),
            text: full.then(|| text.to_owned()),
        });
    }
    pub fn observe(&mut self, row: &Value, offset: u64, full: bool) {
        let typ = row["type"].as_str().unwrap_or("");
        let p = &row["payload"];
        let claude = matches!(typ, "user" | "assistant")
            && row["message"].is_object()
            && (row.get("sessionId").is_some() || row["message"]["role"] == typ);
        let codex = p.is_object()
            && matches!(
                typ,
                "session_meta"
                    | "turn_context"
                    | "turn_attribution"
                    | "event_msg"
                    | "response_item"
            );
        if !claude && !codex {
            return;
        }
        let source = if claude { "claude" } else { "codex" };
        if self.source.as_deref().is_some_and(|s| s != source) {
            return;
        }
        self.source.get_or_insert_with(|| source.to_owned());
        if let Some(t) = field(row, &["timestamp"]) {
            if self.first.is_none() {
                self.first = Some(t.to_owned());
            }
            self.last = Some(t.to_owned());
        }
        if claude {
            self.id = self
                .id
                .take()
                .or_else(|| field(row, &["sessionId"]).map(str::to_owned));
            self.cwd = self
                .cwd
                .take()
                .or_else(|| field(row, &["cwd"]).map(str::to_owned));
            if typ == "assistant" {
                self.assistants += 1;
                self.tools += row["message"]["content"].as_array().map_or(0, |a| {
                    a.iter().filter(|b| b["type"] == "tool_use").count() as u64
                });
            } else if !["isMeta", "isCompactSummary", "isSidechain", "synthetic"]
                .iter()
                .any(|key| row[key] == true)
                && row["syntheticReason"].is_null()
                && !delegated(row)
            {
                self.add(
                    row,
                    &row["message"]["content"],
                    None,
                    Kind::Claude,
                    offset,
                    full,
                );
            }
            return;
        }
        if typ == "session_meta" {
            self.id = field(p, &["id", "session_id"])
                .map(str::to_owned)
                .or(self.id.take());
            self.cwd = field(p, &["cwd"]).map(str::to_owned).or(self.cwd.take());
            self.child |= delegated(p) || child_source(&p["source"]);
            return;
        }
        let pt = p["type"].as_str().unwrap_or("");
        if typ == "turn_context" || pt == "task_started" {
            self.turn = field(p, &["turn_id", "turnId"]).map(str::to_owned);
            self.cwd = self
                .cwd
                .take()
                .or_else(|| field(p, &["cwd"]).map(str::to_owned));
        }
        let turn = field(p, &["turn_id", "turnId"])
            .map(str::to_owned)
            .or_else(|| self.turn.clone());
        if delegated(p) {
            if let Some(t) = &turn {
                self.delegated.insert(t.clone());
            }
            return;
        }
        match (typ, pt, p["role"].as_str()) {
            ("event_msg", "user_message", _) => self.add(
                row,
                p.get("message").unwrap_or(&p["content"]),
                turn,
                Kind::Event,
                offset,
                full,
            ),
            ("response_item", "message", Some("user")) => {
                self.add(row, &p["content"], turn, Kind::Response, offset, full)
            }
            ("response_item", "message", Some("assistant")) => self.assistants += 1,
            ("response_item", "function_call" | "custom_tool_call", _) => self.tools += 1,
            _ => {}
        }
    }

    pub fn discard_text(&mut self) {
        for u in &mut self.users {
            u.text = None;
        }
    }

    pub fn remove_delegated(&mut self) {
        self.users.retain(|u| {
            !self.child && !u.turn.as_ref().is_some_and(|t| self.delegated.contains(t))
        });
    }

    pub fn project(&self, path: &str, full: bool) -> Option<Value> {
        let source = self.source.as_ref()?;
        // Some Codex versions write both the transport message and the UI event.
        // When a turn ID is absent, match equal text one-for-one rather than
        // collapsing repeated human utterances into a single prompt.
        let mut event_turns = HashSet::new();
        let mut unscoped = HashMap::new();
        for u in self.users.iter().filter(|u| u.kind == Kind::Event) {
            if let Some(t) = &u.turn {
                event_turns.insert(t);
            } else {
                *unscoped.entry(&u.key).or_insert(0usize) += 1;
            }
        }
        let mut count = 0u64;
        let mut inputs = Vec::new();
        for u in &self.users {
            if u.kind == Kind::Response {
                if u.turn.as_ref().is_some_and(|t| event_turns.contains(t)) {
                    continue;
                }
                if u.turn.is_none() {
                    if let Some(n) = unscoped.get_mut(&u.key) {
                        if *n > 0 {
                            *n -= 1;
                            continue;
                        }
                    }
                }
            }
            count += 1;
            if full {
                inputs.push(json!({"offset":u.offset,"text":u.text,"timestamp":u.timestamp}));
            }
        }
        let id = self
            .id
            .clone()
            .unwrap_or_else(|| format!("path-{:x}", Sha256::digest(path.as_bytes())));
        let mut session = json!({"id":id,"source":source,"cwd":self.cwd,"path":path,"firstAt":self.first,
            "lastAt":self.last,"assistantCount":self.assistants,"toolCount":self.tools,"userCount":count});
        if full {
            session["inputs"] = Value::Array(inputs);
        }
        Some(session)
    }
}
