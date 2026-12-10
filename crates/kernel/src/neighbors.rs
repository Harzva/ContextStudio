//! Exact mutual-neighbor graph over precomputed, L2-normalized user features.
//! Input order identifies documents; each posting list is strictly increasing by
//! document index. Term order defines float32 accumulation order, as in the
//! original report. Matrix storage is one row, regardless of document count.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cmp::Ordering;

const K: usize = 12;
const MAX_DOCUMENTS: usize = 20_000;
const MAX_DIMENSIONS: usize = 128;
const MAX_TERMS: usize = 200_000;
const MAX_POSTINGS: usize = 1_500_000;
const MAX_PAIR_UPDATES: u64 = 200_000_000;
const MAX_ROLE_COMPONENTS: usize = 500_000_000;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Features {
    v: u8,
    roles: Vec<Vec<f32>>,
    terms: Vec<Vec<(usize, f64)>>,
}

// For each document, record the start of its strictly upper-triangular
// contribution to each posting list. Iteration order matches input term order.
type TermOffsets = Vec<Vec<(usize, usize)>>;

fn validate(features: &Features) -> Result<TermOffsets, String> {
    if features.v != 1 {
        return Err("neighbors requires protocol v: 1".into());
    }
    let n = features.roles.len();
    let dim = features.roles.first().map_or(0, Vec::len);
    if n > MAX_DOCUMENTS || dim > MAX_DIMENSIONS || features.terms.len() > MAX_TERMS {
        return Err("graph exceeds document, dimension or term limit".into());
    }
    for role in &features.roles {
        if role.len() != dim || role.iter().any(|&x| !x.is_finite() || x < 0.0) {
            return Err("roles must have equal dimensions and finite nonnegative values".into());
        }
        if role.iter().map(|&x| f64::from(x).powi(2)).sum::<f64>() > 1.00001 {
            return Err("role vectors must have L2 norm at most 1".into());
        }
    }
    let mut offsets = vec![Vec::new(); n];
    let mut norms = vec![0.0; n];
    let mut posting_count = 0;
    let mut updates = 0;
    for (term, postings) in features.terms.iter().enumerate() {
        posting_count += postings.len();
        if posting_count > MAX_POSTINGS {
            return Err("too many term postings".into());
        }
        let count = postings.len() as u64;
        updates += count * count.saturating_sub(1) / 2;
        if updates > MAX_PAIR_UPDATES {
            return Err("term lists exceed pair update budget".into());
        }
        let mut last = None;
        for (offset, &(doc, value)) in postings.iter().enumerate() {
            if doc >= n || last.is_some_and(|prev| prev >= doc) {
                return Err("posting indices must be in range and strictly increasing".into());
            }
            if !value.is_finite() || value <= 0.0 || value > 1.00001 {
                return Err("expected positive normalized term weights".into());
            }
            norms[doc] += value * value;
            if norms[doc] > 1.00001 {
                return Err("document term vectors must have L2 norm at most 1".into());
            }
            if offset + 1 < postings.len() {
                offsets[doc].push((term, offset));
            }
            last = Some(doc);
        }
    }
    Ok(offsets)
}

#[derive(Clone, Copy, Serialize)]
struct Neighbor {
    j: usize,
    score: f64,
}

fn best_first(a: Neighbor, b: Neighbor) -> Ordering {
    b.score.total_cmp(&a.score).then_with(|| a.j.cmp(&b.j))
}

fn offer(row: &mut Vec<Neighbor>, candidate: Neighbor) {
    if row.len() == K && best_first(candidate, row[K - 1]) != Ordering::Less {
        return;
    }
    let index = row.partition_point(|&prev| best_first(prev, candidate) == Ordering::Less);
    if row.len() == K {
        row.pop();
    }
    row.insert(index, candidate);
}

fn rank(features: &Features, offsets: TermOffsets) -> Result<Vec<Vec<Neighbor>>, String> {
    let n = features.roles.len();
    let mut best: Vec<_> = (0..n).map(|_| Vec::with_capacity(K)).collect();
    let mut texts = vec![0.0f32; n];
    let mut marked = vec![false; n];
    let mut touched = Vec::new();
    let mut role_work = 0;
    for (i, terms) in offsets.into_iter().enumerate() {
        for (term, offset) in terms {
            let postings = &features.terms[term];
            let x = postings[offset].1;
            for &(j, y) in &postings[offset + 1..] {
                if !marked[j] {
                    touched.push(j);
                    marked[j] = true;
                }
                // JS Float32Array rounds the sum once *after* the f64 product.
                texts[j] = (f64::from(texts[j]) + x * y) as f32;
            }
        }
        for j in touched.drain(..) {
            marked[j] = false;
            let text = f64::from(std::mem::take(&mut texts[j]));
            if text < 0.082 {
                continue;
            }
            let role = &features.roles[i];
            role_work += role.len();
            if role_work > MAX_ROLE_COMPONENTS {
                return Err("graph exceeds role comparison budget".into());
            }
            let dot = role
                .iter()
                .zip(&features.roles[j])
                .map(|(&a, &b)| f64::from(a) * f64::from(b))
                .sum::<f64>();
            let score = 0.76 * text + 0.24 * dot;
            if score >= 0.138 {
                offer(&mut best[i], Neighbor { j, score });
                offer(&mut best[j], Neighbor { j: i, score });
            }
        }
    }
    Ok(best)
}

pub fn run(req: Value) -> Result<Value, String> {
    let features: Features = serde_json::from_value(req)
        .map_err(|e| format!("invalid neighbors features: {e}"))?;
    let offsets = validate(&features)?;
    let best = rank(&features, offsets)?;
    let mut edges = Vec::new();
    for (i, row) in best.iter().enumerate() {
        for &Neighbor { j, score } in row {
            if j > i && best[j].iter().any(|item| item.j == i) {
                let weight = (score * 10_000.0).round() / 10_000.0;
                edges.push(json!({"source": i, "target": j, "weight": weight}));
            }
        }
    }
    Ok(json!({"v": 1, "neighbors": best, "edges": edges}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranks_symmetric_pairs_and_selects_mutual_ties_by_index() {
        let docs = 14;
        let roles = vec![vec![1.0]; docs];
        let postings: Vec<_> = (0..docs).map(|i| (i, 1.0)).collect();
        let result = run(json!({"v": 1, "roles": roles, "terms": [postings]})).unwrap();
        let rows = result["neighbors"].as_array().unwrap();
        assert!(rows.iter().all(|row| row.as_array().unwrap().len() == K));
        assert_eq!(rows[0][K - 1], json!({"j": 12, "score": 1.0}));
        assert_eq!(rows[13][0]["j"], 0);
        let edges = result["edges"].as_array().unwrap();
        assert_eq!(edges.len(), 78);
        assert!(edges
            .iter()
            .all(|edge| edge["target"] != 13 && edge["weight"] == 1.0));
    }

    #[test]
    fn matches_float32_lexical_accumulation_and_persisted_rounding() {
        let result = run(json!({
            "v": 1,
            "roles": [[1.0], [0.5]],
            "terms": [[[0, 0.37], [1, 0.71]], [[0, 0.13], [1, 0.19]]]
        }))
        .unwrap();
        let first = (0.37f64 * 0.71) as f32;
        let text = (f64::from(first) + 0.13 * 0.19) as f32;
        let score = 0.76 * f64::from(text) + 0.24 * 0.5;
        assert_eq!(result["neighbors"][0][0]["score"], score);
        assert_eq!(result["edges"][0]["weight"], 0.3384);
    }

    #[test]
    fn rejects_duplicate_postings_and_malformed_shapes() {
        for terms in [
            json!([[[0, 0.4], [0, 0.5]]]),
            json!([[[3, 0.1]]]),
            json!([[[0, -1.0]]]),
        ] {
            assert!(run(json!({"v": 1, "roles": [[1], [0]], "terms": terms})).is_err());
        }
        assert!(run(json!({"v": 1, "roles": [[1], [0, 1]], "terms": []})).is_err());
    }

    #[test]
    fn lex_gate_excludes_role_only_and_blended_gate_excludes_weak_matches() {
        let result = run(json!({
            "v": 1,
            "roles": [[1], [1], [0], [0]],
            "terms": [[[0, 0.1], [1, 0.1]], [[2, 0.3], [3, 0.3]]]
        }))
        .unwrap();
        assert_eq!(result["edges"], json!([]));
        assert_eq!(result["neighbors"], json!([[], [], [], []]));
    }
}
