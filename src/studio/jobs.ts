import type { Proposal } from './illustrations';
import type { QuizQuestion } from '../game/types';
import {
  cells,
  defaultConfig,
  duplicate,
  norm,
  type Config,
  type Source,
  type Plan,
  type Cell,
} from './model';

export type DocumentFile = { file: File; id: string; count: number; preview: string };
export type Job = {
  id: string;
  stage: number;
  docs: DocumentFile[];
  pages: Source[];
  plan: Plan;
  config: Config;
  items: QuizQuestion[];
  consent: boolean;
  visualConsent?: boolean;
  allowNvidia?: boolean;
  proposals?: Record<string, Proposal>;
  manual: boolean;
  attempts: Record<string, number>;
  rejected: number;
  pending: string[];
  summaries: any[];
  notes: Record<string, string>;
  until: number;
};
export type RequestFn = (action: string, body: any) => Promise<any>;
export const digest = async (data: ArrayBuffer) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
export async function fresh(uid: string): Promise<Job> {
  const prefix = await digest(new TextEncoder().encode(uid).buffer);
  return {
    id: prefix.slice(0, 24) + '-' + crypto.randomUUID(),
    stage: 0,
    docs: [],
    pages: [],
    plan: {
      title: '',
      subject: '',
      topics: Array.from({ length: 3 }, () => ({ name: '', refs: [], objectives: [], facts: [] })),
    },
    config: defaultConfig,
    items: [],
    consent: false,
    manual: false,
    attempts: {},
    rejected: 0,
    pending: [],
    summaries: [],
    notes: {},
    until: 0,
  };
}
// Keep the original blobs in a separate object store. Edits should never rewrite 40 MB.
export async function checkpoint(
  uid: string,
  job?: Job | null,
  files = false,
): Promise<Job | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('yh-studio-v2', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('drafts');
      req.result.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<Job | undefined>((resolve, reject) => {
      const tx = db.transaction(['drafts', 'files'], job === undefined ? 'readonly' : 'readwrite');
      const drafts = tx.objectStore('drafts'),
        blobs = tx.objectStore('files');
      let state: IDBRequest | undefined, docs: IDBRequest | undefined;
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        const saved = state?.result;
        resolve(
          saved
            ? { ...saved, docs: docs?.result || [], consent: false, visualConsent: false, allowNvidia: false, until: 0 }
            : undefined,
        );
      };
      if (job === null) {
        drafts.delete(uid);
        blobs.delete(uid);
      } else if (job) {
        drafts.put({ ...job, docs: [], consent: false, visualConsent: false, allowNvidia: false }, uid);
        if (files) blobs.put(job.docs, uid);
      } else {
        state = drafts.get(uid);
        docs = blobs.get(uid);
      }
    });
  } finally {
    db.close();
  }
}
export const readable = (j: Job) => j.pages.filter((p) => norm(p.text) && !duplicate(p, j.pages));
export function compact(pages: Source[]) {
  return pages.map(({ thumb, nativeText, ...page }) => page);
}
// Split on lines where possible. Never change the original evidence or its file ID.
export function chunks(pages: Source[], limit = 8500) {
  const groups: Source[][] = [];
  let size = 0;
  for (const page of pages) {
    let text = page.text;
    while (text.length) {
      let cut = limit;
      if (text.length > limit) {
        const split = text.lastIndexOf('\n', limit);
        if (split > limit * 0.6) cut = split + 1;
      }
      const part = text.slice(0, cut);
      text = text.slice(cut);
      if (!norm(part)) continue;
      if (
        !groups.length ||
        size + part.length + 135 > limit ||
        groups.at(-1)!.some((p) => p.id === page.id)
      ) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1)!.push({ ...page, text: part });
      size += part.length + 135;
    }
  }
  return groups;
}
export async function analyze(job: Job, request: RequestFn, save: (j: Job) => Promise<void>) {
  const groups = chunks(readable(job));
  if (job.pages.some((p) => p.review)) throw Error('راجع الصفحات غير المؤكدة.');
  if (!groups.length) throw Error('لا يوجد نص مقروء. صحّح الصفحات أو اختر الإنشاء اليدوي.');
  let j = job;
  if (groups.length > 1) {
    for (let i = j.summaries.length; i < groups.length; i++) {
      const summary = await request('summary', { pages: compact(groups[i]) });
      j = { ...j, summaries: [...j.summaries, summary] };
      await save(j);
    }
  }
  let parts = j.summaries;
  while (parts.length > 4) {
    const merged = [];
    for (let i = 0; i < parts.length; i += 4) {
      const group = parts.slice(i, i + 4),
        m: Plan = await request('combine', { chunks: group });
      merged.push({
        ids: group.flatMap((x) => x.ids),
        summary: m.topics.map((t) => t.name),
        facts: m.topics.flatMap((t) => t.facts.slice(0, 3)),
      });
    }
    parts = merged;
  }
  const plan =
    groups.length === 1
      ? await request('analyze', { pages: compact(groups[0]) })
      : await request('combine', { chunks: parts });
  await save({ ...j, plan, stage: 2 });
}
export const previous = (j: Job, skip: string[]) =>
  j.items.filter((q) => !skip.includes(q.id)).map(({ id, prompt, answer }) => ({ id, prompt, answer }));
export function focused(j: Job, c: Cell) {
  const t = j.plan.topics[c.cat];
  const pages = readable(j);
  const preferred = pages.filter((p) => t.refs.includes(p.id));
  const pool = preferred.length ? preferred : pages;
  const groups = chunks(pool, 7600);
  const turn = (j.attempts[c.id] || 0) + c.team;
  if (groups.length <= 1 || pool.length === 1) return compact(groups[turn % groups.length] || []);
  // Sample across the lesson instead of always generating from its first chunk.
  // Each excerpt is contiguous. Rotate the window for retries and later teams.
  const count = Math.min(pool.length, 9);
  const limit = Math.floor(7200 / count);
  const used = new Set(j.items.map((q) => q.sourceRef));
  const sorted = [...pool].sort((a, b) => Number(used.has(a.id)) - Number(used.has(b.id)));
  return compact(
    Array.from({ length: count }, (_, i) => {
      const p = sorted[(Math.floor((i * pool.length) / count) + turn) % pool.length];
      const slices = chunks([p], limit);
      const part = slices[(turn + i) % slices.length]?.[0] || p;
      return part;
    }),
  );
}
export async function generate(
  start: Job,
  request: RequestFn,
  save: (j: Job) => Promise<void>,
  only?: string,
) {
  let j = start;
  const matrix = cells(j.config, j.plan.topics.length);
  if (!readable(j).length) throw Error('لا يوجد نص لتوليد الأسئلة.');
  const commit = async (p: Partial<Job>) => {
    j = { ...j, ...p };
    await save(j);
  };
  for (let turn = 0; turn < 3; turn++) {
    for (let cat = 0; cat < j.plan.topics.length; cat++) {
      const topic = j.plan.topics[cat];
      const target = matrix.filter((c) => c.cat === cat && (!only || only === c.id));
      let todo = target.filter(
        (c) => !j.items.some((q) => q.id === c.id) && (j.attempts[c.id] || 0) < 3,
      );
      while (todo.length || target.some((c) => j.pending.includes(c.id))) {
        const pending = target.filter((c) => j.pending.includes(c.id));
        if (!pending.length) {
          const batch = todo.splice(0, 9),
            slots = batch.map((c) => c.id);
          const { items, rejected } = await request('generate', {
            name: topic.name,
            config: j.config,
            slots,
            pages: focused(j, batch[0]),
            objectives: topic.objectives,
            feedback: j.notes,
            previous: previous(j, slots),
          });
          const attempts = { ...j.attempts };
          for (const id of slots) attempts[id] = (attempts[id] || 0) + 1;
          await commit({
            attempts,
            items: [...j.items, ...items],
            pending: [...j.pending, ...items.map((q: QuizQuestion) => q.id)],
            rejected: j.rejected + rejected,
          });
          continue;
        }
        const slots = pending.map((c) => c.id),
          items = j.items.filter((q) => slots.includes(q.id));
        const pages = readable(j)
          .filter((p) => items.some((q) => q.sourceRef === p.id))
          .map((p) => {
            if (p.text.length <= 12000) return p;
            return {
              ...p,
              text: items
                .filter((q) => q.sourceRef === p.id)
                .map((q) => q.sourceSnippet)
                .join('\n'),
            };
          });
        const { checks } = await request('verify', {
          name: topic.name,
          config: j.config,
          slots,
          pages: compact(pages),
          previous: previous(j, slots),
          items,
        });
        const notes = { ...j.notes },
          next: QuizQuestion[] = [];
        let rejected = 0;
        for (const q of j.items) {
          if (!slots.includes(q.id)) {
            next.push(q);
            continue;
          }
          const check = checks.find((x: any) => x.id === q.id);
          if (check?.pass === false) {
            rejected++;
            notes[q.id] = check.reason || 'لم يجتز التدقيق.';
            continue;
          }
          delete notes[q.id];
          const verified = check?.pass === true;
          next.push({
            ...q,
            verificationStatus: verified ? 'verified' : 'unverified',
            status: verified && !q.isSensitiveReligious ? 'approved' : 'needs_review',
          });
        }
        await commit({
          notes,
          items: next,
          rejected: j.rejected + rejected,
          pending: j.pending.filter((id) => !slots.includes(id)),
        });
      }
    }
  }
  await commit({ stage: 4 });
}
