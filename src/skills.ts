import { readdir, readFile, stat } from "node:fs/promises";
import { join, basename } from "node:path";

export interface SkillFile {
  name: string;
  path: string;
  content: string;
}

const SEARCH_DIRS = [
  process.env.TENCENT_MCP_SKILLS_DIR ?? "",
  "/app/config/skills",
  "config/skills",
  "skills",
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
