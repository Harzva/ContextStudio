// Calendar boundaries match Context Wrapped: local dates, even across DST.
// Input timestamps are index metadata. This query never selects input text.
export function reportYear(value) {
  if (value === undefined) return undefined;
  if (!['string', 'number'].includes(typeof value) || !/^20\d{2}$/.test(String(value))) {
    throw Error('Expected a report year between 2000 and 2099');
  }
  return Number(value);
}

// A session can continue next year. Prefer individual timestamps and account
// for missing ones only once. Never assign undated inputs across a year boundary.
const activity = `
  WITH dated AS (
    SELECT i.session_id, o.occurred_at AS at
    FROM local_input_origin o JOIN inputs i ON i.id=o.input_id
    WHERE o.occurred_at IS NOT NULL
  ), counts AS (
    SELECT session_id, COUNT(*) AS n FROM dated GROUP BY session_id
  )
  SELECT session_id, at, 1 AS n, 0 AS estimated FROM dated
  UNION ALL
  SELECT s.id, s.first_at, s.users - COALESCE(c.n,0), 1
  FROM sessions s LEFT JOIN counts c ON s.id=c.session_id
  WHERE s.first_at IS NOT NULL AND s.users > COALESCE(c.n,0)
    AND (s.last_at IS NULL OR strftime('%Y',s.first_at,'localtime')=strftime('%Y',s.last_at,'localtime'))
`;

function group(map, key, fields) {
  if (!map.has(key)) map.set(key, { ...fields, sessions: 0, userInputs: 0 });
  return map.get(key);
}

export function annualReport(db, requestedYear) {
  const availableYears = db.prepare(`
    SELECT DISTINCT CAST(strftime('%Y',at,'localtime') AS INTEGER) AS year
    FROM (${activity}) WHERE year BETWEEN 2000 AND 2099 ORDER BY year DESC
  `).all().map(row => row.year);
  const year = reportYear(requestedYear) ?? availableYears[0] ?? new Date().getFullYear();
  const start = new Date(year,0,1).toISOString();
  const end = new Date(year+1,0,1).toISOString();
  const rows = db.prepare(`
    SELECT a.*, s.source, s.project, s.project_id
    FROM (${activity}) a JOIN sessions s ON s.id=a.session_id
    WHERE at>=? AND at<? ORDER BY at
  `).iterate(start,end);
  return summarizeActivity(year,availableYears,rows);
}

// Both the persistent index and a one-off local scan supply chronological rows.
// In particular, never add up truncated project lists or per-tool top tens.
export function summarizeActivity(year, availableYears, rows) {
  const daily = Array((Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/86400000).fill(0);
  const hours = Array(24).fill(0), depth = Array(4).fill(0);
  const months = new Map(), sources = new Map(), projects = new Map(), sizes = new Map();
  let userInputs = 0, longest = 0, estimatedInputs = 0;
  for (const {session_id, at, n, source, project, project_id, estimated} of rows) {
    const date = new Date(at);
    const day = (Date.UTC(year,date.getMonth(),date.getDate())-Date.UTC(year,0,1))/86400000;
    const month = year+'-'+String(date.getMonth()+1).padStart(2,'0');
    daily[day] += n;
    hours[date.getHours()] += n;
    userInputs += n;
    if (estimated) estimatedInputs += n;
    const first = !sizes.has(session_id);
    const size = (sizes.get(session_id) || 0) + n;
    sizes.set(session_id,size);
    longest = Math.max(longest,size);
    // Sessions are counted in their first active month of this year. Inputs
    // always count toward the month in which they occurred.
    for (const row of [
      group(months,month,{month}),
      group(sources,source,{source}),
      ...(project_id ? [group(projects,project_id,{project_id,project})] : []),
    ]) {
      row.userInputs += n;
      if (first) row.sessions++;
    }
  }
  for (const n of sizes.values()) depth[n===1 ? 0 : n<=5 ? 1 : n<=20 ? 2 : 3]++;
  const projectDistribution = [0,0,0,0];
  for(const {userInputs:n} of projects.values()) {
    projectDistribution[n===1 ? 0 : n<10 ? 1 : n<50 ? 2 : 3]++;
  }
  const ranked = map => [...map.values()].sort((a,b) => b.sessions-a.sessions || b.userInputs-a.userInputs);
  return {
    year, availableYears, sessions: { n:sizes.size, userInputs }, estimatedInputs,
    projectCount: projects.size, projectDistribution, sources: ranked(sources), projects: ranked(projects).slice(0,100),
    months: [...months.values()], daily, hours, depth, longest, granularity:'day',
  };
}
