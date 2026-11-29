import fs from 'node:fs';

const [osvPath, kevPath] = process.argv.slice(2);
const osv = JSON.parse(fs.readFileSync(osvPath, 'utf8'));
const summary = process.env.GITHUB_STEP_SUMMARY;
const sicuro = (value) => String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const emit = (line) => {
  console.log(line);
  if (summary) fs.appendFileSync(summary, `${line}\n`);
};
let kev;
try {
  kev = JSON.parse(fs.readFileSync(kevPath, 'utf8'));
  if (!Array.isArray(kev?.vulnerabilities)) throw new Error('schema KEV');
} catch {
  emit('::warning::KEV: feed illeggibile');
  process.exit(0);
}
const kevCves = new Set(kev.vulnerabilities.map((entry) => typeof entry?.cveID === 'string' ? entry.cveID.toUpperCase() : undefined).filter(Boolean));
if (!kevCves.size) {
  emit('::warning::KEV: feed vuoto');
  process.exit(0);
}

let blocked = false;
for (const result of osv.results ?? []) for (const finding of result.packages ?? []) {
  const name = sicuro(finding.package?.name ?? 'sconosciuto');
  const version = sicuro(finding.package?.version ?? 'sconosciuta');
  for (const vulnerability of finding.vulnerabilities ?? []) {
    const cves = [vulnerability.id, ...(vulnerability.aliases ?? [])]
      .filter((id) => /^CVE-\d{4}-\d{4,}$/i.test(id ?? ''))
      .map((id) => id.toUpperCase());
    const kevCve = cves.find((cve) => kevCves.has(cve));
    if (kevCve) {
      blocked = true;
      emit(`KEV: ${kevCve} ${name}@${version}`);
    } else emit(`::warning::OSV: ${sicuro(vulnerability.id)} ${name}@${version}`);
  }
}
process.exit(blocked ? 1 : 0);
