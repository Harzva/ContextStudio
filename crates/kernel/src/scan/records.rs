//! A JSONL record may contain a complete compaction history or a base64 image.
//! Buffer common records for fast slice parsing. On larger records, hash up
//! to the next LF while parsing just the fields used by Session::observe.
use super::{events::Session, ResultBox, MAX_LINE};
use serde::de::{DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::fmt;
use std::io::{self, BufRead, BufReader, Read};

const INLINE: u64 = 1024 * 1024;

pub(super) fn read<R: BufRead>(
    mut reader: R,
    start: u64,
    mut digest: [u8; 32],
    mut session: Option<&mut Session>,
    full: bool,
) -> ResultBox<([u8; 32], bool, u64, u64)> {
    let mut line = Vec::new();
    let mut bytes = 0;
    let mut large = 0;
    let mut closed = true;
    loop {
        line.clear();
        let n = Read::by_ref(&mut reader)
            .take(INLINE)
            .read_until(b'\n', &mut line)? as u64;
        if n == 0 {
            break;
        }
        closed = line.last() == Some(&b'\n');
        let hash = Sha256::new().chain_update(digest).chain_update(&line);
        let (len, hash, row, blank) = if n == INLINE && !closed {
            let mut tail = Tail {
                reader: &mut reader,
                hash,
                len: n,
                closed: false,
                blank: line.iter().all(u8::is_ascii_whitespace),
            };
            let row = if session.is_some() {
                let stream = BufReader::new(line.as_slice().chain(&mut tail));
                let mut de = serde_json::Deserializer::from_reader(stream);
                let parsed = Part::Row
                    .deserialize(&mut de)
                    .and_then(|v| de.end().map(|_| v));
                match parsed {
                    Ok(v) => Some(v),
                    Err(e) if e.is_io() => return Err(e.into()),
                    Err(_) => None,
                }
            } else {
                None
            };
            // Syntax errors may occur before the record's end. Always finish
            // hashing its bytes and resume at the following record.
            io::copy(&mut tail, &mut io::sink())?;
            closed = tail.closed;
            (tail.len, tail.hash, row, tail.blank)
        } else {
            let row = session
                .as_ref()
                .and_then(|_| serde_json::from_slice(&line).ok());
            let blank =
                row.is_none() && session.is_some() && line.iter().all(u8::is_ascii_whitespace);
            (n, hash, row, blank)
        };
        if let Some(data) = session.as_deref_mut() {
            if let Some(row) = row {
                data.observe(&row, start + bytes, full);
            } else if closed && !blank {
                data.invalid += 1;
            }
        }
        bytes += len;
        large += u64::from(len > MAX_LINE);
        digest = hash.finalize().into();
    }
    Ok((digest, closed, bytes, large))
}

struct Tail<'a, R> {
    reader: &'a mut R,
    hash: Sha256,
    len: u64,
    closed: bool,
    blank: bool,
}

impl<R: BufRead> Read for Tail<'_, R> {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if self.closed || out.is_empty() {
            return Ok(0);
        }
        let buf = self.reader.fill_buf()?;
        let buf = &buf[..buf.len().min(out.len())];
        let n = buf
            .iter()
            .position(|b| *b == b'\n')
            .map_or(buf.len(), |i| i + 1);
        let chunk = &buf[..n];
        out[..n].copy_from_slice(chunk);
        self.hash.update(chunk);
        self.len += n as u64;
        self.closed = chunk.last() == Some(&b'\n');
        self.blank = self.blank && chunk.iter().all(u8::is_ascii_whitespace);
        self.reader.consume(n);
        Ok(n)
    }
}

// Match the projection to events.rs. Keep field order irrelevant: when the
// discriminator has not arrived yet, retain any potential user content.
#[derive(Clone, Copy)]
enum Part {
    Row,
    Payload,
    Message,
    Content,
    Block,
    Source,
    Attribution,
    Scalar,
}

impl Part {
    fn field(self, key: &str, fields: &Map<String, Value>) -> Option<Self> {
        use Part::*;
        let typ = fields.get("type").and_then(Value::as_str);
        match (self, key) {
            (Row, "payload")
                if matches!(
                    typ,
                    None | Some(
                        "session_meta"
                            | "turn_context"
                            | "turn_attribution"
                            | "event_msg"
                            | "response_item"
                    )
                ) =>
            {
                Some(Payload)
            }
            (Row, "message") if matches!(typ, None | Some("user" | "assistant")) => Some(Message),
            (
                Row,
                "timestamp" | "sessionId" | "isMeta" | "isCompactSummary" | "isSidechain"
                | "synthetic" | "syntheticReason",
            ) => Some(Scalar),
            (Row | Payload, "cwd" | "origin") => Some(Scalar),
            (Row | Payload | Block, "type") => Some(Scalar),
            (Row | Payload, "turnAttribution") => Some(Attribution),
            (Row | Payload | Attribution, "parent_turn_id" | "parentTurnId") => Some(Scalar),
            (Row | Payload, "parent_thread_id" | "parentThreadId" | "agent_role") => Some(Scalar),
            (Payload, "id" | "session_id" | "turn_id" | "turnId") => Some(Scalar),
            (Payload, "source") => Some(Source),
            (Source, "subagent" | "exec" | "parent_thread_id") => Some(Scalar),
            (Payload | Message, "role") => Some(Scalar),
            (Payload, "message") if matches!(typ, None | Some("user_message")) => Some(Content),
            (Payload, "content") if matches!(typ, None | Some("user_message")) => Some(Content),
            (Payload, "content")
                if typ == Some("message") && !fields.get("role").is_some_and(|r| r != "user") =>
            {
                Some(Content)
            }
            (Message, "content") => Some(Content),
            (Block, "text") if matches!(typ, None | Some("text" | "input_text")) => Some(Scalar),
            _ => None,
        }
    }
}

impl<'de> DeserializeSeed<'de> for Part {
    type Value = Value;
    fn deserialize<D: Deserializer<'de>>(self, de: D) -> Result<Value, D::Error> {
        de.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for Part {
    type Value = Value;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a JSON value")
    }
    fn visit_unit<E>(self) -> Result<Value, E> {
        Ok(Value::Null)
    }
    fn visit_bool<E>(self, v: bool) -> Result<Value, E> {
        Ok(Value::Bool(v))
    }
    fn visit_str<E>(self, v: &str) -> Result<Value, E> {
        Ok(Value::String(v.to_owned()))
    }
    fn visit_i64<E>(self, v: i64) -> Result<Value, E> {
        Ok(v.into())
    }
    fn visit_u64<E>(self, v: u64) -> Result<Value, E> {
        Ok(v.into())
    }
    fn visit_f64<E>(self, v: f64) -> Result<Value, E> {
        Ok(v.into())
    }

    fn visit_map<M: MapAccess<'de>>(self, mut map: M) -> Result<Value, M::Error> {
        let mut fields = Map::new();
        while let Some(key) = map.next_key::<String>()? {
            if let Some(part) = self.field(&key, &fields) {
                fields.insert(key, map.next_value_seed(part)?);
            } else {
                map.next_value::<IgnoredAny>()?;
            }
        }
        Ok(Value::Object(fields))
    }
    fn visit_seq<S: SeqAccess<'de>>(self, mut seq: S) -> Result<Value, S::Error> {
        let mut blocks = Vec::new();
        if matches!(self, Self::Content) {
            while let Some(block) = seq.next_element_seed(Self::Block)? {
                if matches!(
                    block["type"].as_str(),
                    Some("text" | "input_text" | "tool_result" | "function_result" | "tool_use")
                ) {
                    blocks.push(block);
                }
            }
        } else {
            while seq.next_element::<IgnoredAny>()?.is_some() {}
        }
        Ok(Value::Array(blocks))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn padded<'a>(before: &'a str, n: u64, after: &'a str) -> impl BufRead + 'a {
        BufReader::with_capacity(
            8191,
            before
                .as_bytes()
                .chain(io::repeat(b'x').take(n))
                .chain(after.as_bytes()),
        )
    }

    #[test]
    fn oversized_history_then_user_preserves_digest_offsets_and_append() {
        let before = r#"{"type":"compacted","payload":{"replacement_history":[{"content":""#;
        let after = "\"}]}}\r\n";
        let length = before.len() as u64 + MAX_LINE + after.len() as u64;
        let user = r#"{"type":"event_msg","timestamp":"2026-01-01","payload":{"type":"user_message","message":"继续"}}"#;
        let mut session = Session::default();
        let seed = [5; 32];
        let mut expected = Sha256::new().chain_update(seed).chain_update(before);
        for _ in 0..MAX_LINE / 8192 {
            expected.update([b'x'; 8192]);
        }
        let hash: [u8; 32] = expected.chain_update(after).finalize().into();
        let prefix = read(padded(before, MAX_LINE, after), 7, seed, None, false).unwrap();
        assert_eq!(prefix, (hash, true, length, 1));
        let expected = read(user.as_bytes(), 7 + length, hash, None, false).unwrap();
        let mut input = padded(before, MAX_LINE, after).chain(user.as_bytes());
        let (digest, closed, bytes, large) =
            read(&mut input, 7, seed, Some(&mut session), true).unwrap();
        assert_eq!(
            (digest, closed, bytes, large),
            (expected.0, false, length + user.len() as u64, 1)
        );
        let report = session.project("fixture", true).unwrap();
        assert_eq!(
            report["inputs"],
            json!([{"offset":7+length,"text":"继续","timestamp":"2026-01-01"}])
        );
        assert_eq!(session.invalid, 0);
    }

    #[test]
    fn oversized_images_do_not_hide_text_even_if_type_arrives_last() {
        let cases = [
            (
                r#"{"message":{"content":[{"type":"image","source":{"data":""#,
                r#""}},{"text":"你好","type":"text"}],"role":"user"},"sessionId":"s","type":"user"}"#,
                "claude",
            ),
            (
                r#"{"payload":{"content":[{"type":"input_image","image_url":""#,
                r#""},{"type":"input_text","text":"你好"}],"role":"user","type":"message"},"type":"response_item"}"#,
                "codex",
            ),
            (
                r#"{"type":"event_msg","payload":{"type":"user_message","images":[""#,
                r#""],"message":"你好"}}"#,
                "codex",
            ),
        ];
        for (before, after, source) in cases {
            let mut session = Session::default();
            let (_, closed, _, large) = read(
                padded(before, MAX_LINE, after),
                12,
                [0; 32],
                Some(&mut session),
                true,
            )
            .unwrap();
            assert_eq!((closed, large, session.invalid), (false, 1, 0));
            let report = session.project("fixture", true).unwrap();
            assert_eq!(report["source"], source);
            assert_eq!(
                report["inputs"],
                json!([{"offset":12,"text":"你好","timestamp":null}])
            );
        }
    }

    #[test]
    fn stream_projection_matches_event_classification() {
        for rows in [
            vec![
                json!({"type":"session_meta","payload":{"session_id":"s","cwd":"proj","source":{"exec":null}}}),
                json!({"type":"turn_context","payload":{"turnId":"a"}}),
                json!({"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"a"}]}}),
                json!({"type":"event_msg","payload":{"type":"user_message","message":"a"},"timestamp":"t1"}),
                json!({"type":"event_msg","payload":{"turn_id":"b","type":"user_message","message":"hide"}}),
                json!({"type":"turn_attribution","payload":{"turn_id":"b","turnAttribution":{"parentTurnId":"p"}}}),
                json!({"type":"response_item","payload":{"type":"function_call"}}),
                json!({"type":"response_item","payload":{"type":"message","role":"assistant"}}),
            ],
            vec![
                json!({"type":"user","sessionId":"s","message":{"role":"user","content":[{"type":"text","text":"a"},{"type":"text","text":"b"}]},"cwd":"proj"}),
                json!({"type":"user","message":{"role":"user","content":[{"type":"tool_result"},{"type":"text","text":"hide"}]}}),
                json!({"type":"user","message":{"role":"user","content":"hide"},"syntheticReason":{"reason":"attached"}}),
                json!({"type":"user","message":{"role":"user","content":"hide"},"isCompactSummary":true}),
                json!({"type":"user","message":{"role":"user","content":"hide"},"parentTurnId":"a"}),
                json!({"type":"assistant","timestamp":"t2","message":{"role":"assistant","content":[{"type":"tool_use"},{"type":"tool_use"}]}}),
            ],
        ] {
            for full in [true, false] {
                let mut streamed = Session::default();
                let mut reference = Session::default();
                for (i, row) in rows.iter().enumerate() {
                    let bytes = serde_json::to_vec(row).unwrap();
                    let mut de = serde_json::Deserializer::from_reader(bytes.as_slice());
                    let projected = Part::Row.deserialize(&mut de).unwrap();
                    streamed.observe(&projected, i as u64, full);
                    reference.observe(row, i as u64, full);
                }
                streamed.remove_delegated();
                reference.remove_delegated();
                assert_eq!(
                    serde_json::to_value(&streamed).unwrap(),
                    serde_json::to_value(&reference).unwrap()
                );
                assert_eq!(streamed.project("fixture", full).unwrap()["userCount"], 1);
            }
        }
    }

    #[test]
    fn malformed_closed_records_are_drained_but_open_tail_is_retried() {
        let valid = r#"{"type":"user","sessionId":"s","message":{"content":"private marker"}}"#;
        let tail = format!("\n{valid}\n{{\"partial\":\"");
        let start = "invalid ";
        let mut session = Session::default();
        let input = padded(start, INLINE + 5, &tail).chain(io::repeat(b'x').take(INLINE));
        let (_, closed, bytes, _) =
            read(BufReader::new(input), 0, [0; 32], Some(&mut session), false).unwrap();
        assert!(!closed);
        assert_eq!(bytes, (start.len() + tail.len()) as u64 + 2 * INLINE + 5);
        assert_eq!(session.invalid, 1);
        assert_eq!(session.project("fixture", false).unwrap()["userCount"], 1);
        assert!(!serde_json::to_string(&session)
            .unwrap()
            .contains("private marker"));
    }
}
