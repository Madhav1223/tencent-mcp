import { readdir, readFile, stat } from "node:fs/promises";
import { join, basename } from "node:path";

export interface SkillFile {
  name: string;
  path: string;
  content: string;
}

const SEARCH_DIRS = [
  process.env.TENCENT_MCP_SKILLS_DIR ?? "",
  process.env.TENCENT_MCP_CONFIG_DIR ?? "",
  "/app/config/skills",
  "config/skills",
  "./config/skills",
  "skills",
  "./skills",
].filter(Boolean);

export async function listSkills(): Promise<SkillFile[]> {
  const seen = new Set<string>();
  const out: SkillFile[] = [];
  for (const dir of SEARCH_DIRS) {
    const base = dir.endsWith("/skills") ? dir : `${dir.replace(/\/$/, "")}/skills`;
    const candidates = dir.endsWith("skills") ? [dir] : [base, dir];
    for (const p of candidates) {
      if (seen.has(p)) continue;
      seen.add(p);
      try {
        const s = await stat(p);
        if (!s.isDirectory()) continue;
        const files = await readdir(p);
        for (const f of files) {
          if (!f.endsWith(".md") && !f.endsWith(".txt") && !f.endsWith(".json")) continue;
          const full = join(p, f);
          try {
            const content = await readFile(full, "utf8");
            out.push({ name: basename(f, ".md"), path: full, content: content.slice(0, 8000) });
          } catch {}
        }
      } catch {}
    }
  }
  const uniq = new Map<string, SkillFile>();
  for (const s of out) if (!uniq.has(s.name)) uniq.set(s.name, s);
  return [...uniq.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function skillsSummary(): Promise<string> {
  const skills = await listSkills();
  if (skills.length === 0) return "_No skills configured._ Place `.md` files in `config/skills/` (mounted at `/app/config/skills`).";
  return skills.map((s) => `- **${s.name}** \`${s.path}\` — ${s.content.split("\n")[0].slice(0, 120)}`).join("\n");
}
