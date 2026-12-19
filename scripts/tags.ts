/** Genereert docs/TAGS.md: alle tags die het procesmodel aan de (toekomstige) DCS-laag aanbiedt. */
import { writeFileSync, mkdirSync } from 'node:fs';
import { RotaryKilnPlant } from '../src/model/process/plant/plant';

const p = new RotaryKilnPlant();
const rows = [...p.io.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.tag.localeCompare(b.tag));
let md = '# Tag-IO van het procesmodel\n\nGegenereerd met `npm run tags`. AI/DI = lezen (wat de DCS ziet), AO/DO = schrijven (commando\'s).\n';
md += 'Tags volgen de FD\'s van de referentie-installatie (02.x); tags met "(OTS-tag)" of 145-32xx (lansen) zijn OTS-toewijzingen.\n';
for (const kind of ['AI', 'DI', 'AO', 'DO']) {
  md += `\n## ${kind}\n\n| Tag | Omschrijving | Eenheid |\n|---|---|---|\n`;
  for (const r of rows.filter((x) => x.kind === kind)) md += `| \`${r.tag}\` | ${r.desc} | ${r.unit ?? ''} |\n`;
}
md += '\n## Malfuncties (instructeur)\n\n| Object | Malfunctie | Bereik |\n|---|---|---|\n';
for (const m of p.malfunctionList()) for (const d of m.defs) md += `| \`${m.tag}\` | ${d.id}: ${d.label} | ${d.min} … ${d.max} ${d.unit ?? ''} |\n`;
mkdirSync('docs', { recursive: true });
writeFileSync('docs/TAGS.md', md);
console.log(`docs/TAGS.md: ${rows.length} tags`);
