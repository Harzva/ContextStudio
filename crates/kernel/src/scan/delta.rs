use super::{ResultBox, DIR};
use rusqlite::{params, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    since: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Entry {
    pub digest: [u8; 32],
    pub recognized: bool,
    pub invalid: u64,
}

type Manifest = BTreeMap<String, Entry>;

pub struct ChangeSet {
    scope: String,
    prior: Option<Manifest>,
    current: Manifest,
}

impl ChangeSet {
    pub fn open(
        tx: &Transaction,
        roots: &BTreeSet<PathBuf>,
        reports: &BTreeSet<String>,
        request: &Request,
    ) -> ResultBox<Self> {
        let scope = format!(
            "{:x}",
            Sha256::digest(serde_json::to_vec(&(DIR, roots, reports))?)
        );
        let prior = if let Some(cursor) = &request.since {
            let bytes: Option<Vec<u8>> = tx
                .query_row(
                    "SELECT manifest FROM delta_scopes WHERE scope=?1 AND cursor=?2",
                    params![scope, cursor],
                    |row| row.get(0),
                )
                .optional()?;
            bytes
                .map(|blob| serde_json::from_slice::<Manifest>(&blob))
                .transpose()?
        } else {
            None
        };
        Ok(Self {
            scope,
            prior,
            current: Manifest::new(),
        })
    }

    pub fn previous(&self, path: &str) -> Option<&Entry> {
        self.prior.as_ref()?.get(path)
    }

    pub fn record(&mut self, path: &str, entry: Entry) {
        self.current.insert(path.to_owned(), entry);
    }

    pub fn finish(self, tx: &Transaction, snapshot: &str) -> ResultBox<Value> {
        let cursor = format!(
            "{:x}",
            Sha256::new()
                .chain_update(self.scope.as_bytes())
                .chain_update(snapshot.as_bytes())
                .finalize()
        );
        let mode = if self.prior.is_some() {
            "delta"
        } else {
            "full"
        };
        let mut removed = Vec::new();
        if let Some(prior) = &self.prior {
            for (path, entry) in prior {
                if entry.recognized && !self.current.get(path).is_some_and(|e| e.recognized) {
                    removed.push(path);
                }
            }
        }
        // The monotonic counter and scope eviction share the scan transaction.
        // Keep the most recently used 64 scopes and only their latest cursors.
        let tick: i64 = tx.query_row(
            "SELECT COALESCE(MAX(tick),0)+1 FROM delta_scopes",
            [],
            |r| r.get(0),
        )?;
        let touched = tx.execute(
            "UPDATE delta_scopes SET tick=?1 WHERE scope=?2 AND cursor=?3",
            params![tick, self.scope, cursor],
        )?;
        if touched == 0 {
            tx.execute("INSERT OR REPLACE INTO delta_scopes(scope,cursor,tick,manifest) VALUES (?1,?2,?3,?4)",
                params![self.scope,cursor,tick,serde_json::to_vec(&self.current)?])?;
            tx.execute("DELETE FROM delta_scopes WHERE scope IN (SELECT scope FROM delta_scopes ORDER BY tick DESC LIMIT -1 OFFSET 64)",[])?;
        }
        Ok(json!({"mode":mode,"cursor":cursor,"removed":removed}))
    }
}
