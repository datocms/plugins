import { isObject, type RecordLine, type Resource } from '../dump/format';
import { type Field, modelOf, type Schema } from '../schema/schema';
import { mapField, mustHaveValue } from './fields';
import { isLegacyId } from './ids';

export type Status = 'draft' | 'updated' | 'published';

export type PlannedRecord = {
  id: string;
  modelId: string;
  /** Where its line is: the records part and the byte range in it. */
  where: [part: number, start: number, end: number];
  status: Status;
  stage: string | null;
  parentId: string | null;
  position: number | null;
  /** Fields created empty and filled in once every record exists. */
  deferred: string[];
  /** Records that must be created, and published if they are, before it. */
  waitsFor: string[];
};

/** Something in the dump that makes the import impossible. */
export type Problem = { message: string; count: number; examples: string[] };

export type Plan = {
  records: PlannedRecord[];
  problems: Problem[];
  counts: {
    draft: number;
    updated: number;
    published: number;
    legacyIds: number;
    schedules: number;
  };
  /** The most blocks, and the deepest nesting of blocks, in one record. */
  largest: { blocks: number; blocksIn: string; depth: number; depthIn: string };
};

/** The version a record is created from: the published one, if it has one. */
export function firstVersion(line: RecordLine): Resource {
  return line.current.meta?.status === 'draft'
    ? line.current
    : (line.published ?? line.current);
}

/** What is wrong with the records, for one record and for several. */
const MESSAGES = {
  model: [
    'belongs to a model the dump’s schema lacks',
    'belong to a model the dump’s schema lacks',
  ],
  record: [
    'links to a record the dump does not contain',
    'link to a record the dump does not contain',
  ],
  upload: [
    'uses an asset the dump does not contain',
    'use an asset the dump does not contain',
  ],
  parent: [
    'has a parent record the dump does not contain',
    'have a parent record the dump does not contain',
  ],
  invalid: [
    'is marked as invalid in the source project, so the API would refuse it. Fix it there and export again',
    'are marked as invalid in the source project, so the API would refuse them. Fix them there and export again',
  ],
  unpublished: [
    'is published and links to a record that is not, which the API does not allow. Publish or unlink it in the source project and export again',
    'are published and link to a record that is not, which the API does not allow. Publish or unlink them in the source project and export again',
  ],
  duplicate: [
    'has, in a field that must be unique, a value another record has too, so the API would refuse it. Change it in the source project and export again',
    'have, in a field that must be unique, a value another record has too, so the API would refuse them. Change them in the source project and export again',
  ],
  singleton: [
    'belongs to a single-instance model that has more than one record, and the API allows one. Delete the others in the source project and export again',
    'belong to a single-instance model that has more than one record, and the API allows one. Delete the others in the source project and export again',
  ],
  loop: [
    'links to itself through a required field, so it cannot be created',
    'link to each other in a loop through required fields, so none of them can be created first',
  ],
};

type Draft = PlannedRecord & {
  createdAt: string;
  /** The records each field of the first version points to. */
  links: Map<string, Set<string>>;
};

/**
 * Reads every record of the dump once and works out the order they can be
 * created in: a record needs its link targets, its tree parent and the
 * sibling before it to exist first. Where links form a loop, the links that
 * point forward are left out at creation and filled in afterwards.
 */
export class Planner {
  private readonly drafts: Draft[] = [];
  private readonly found = new Map<keyof typeof MESSAGES, Set<string>>();
  /** By unique field and version: each value, with the record that has it. */
  private readonly taken = new Map<string, Map<string, string>>();
  /** Each record some record links to, with one record that does. */
  private readonly linked = new Map<string, string>();
  /** The first record of each single-instance model. */
  private readonly singletons = new Map<string, string>();
  private readonly largest: Plan['largest'] = {
    blocks: 0,
    blocksIn: '',
    depth: 0,
    depthIn: '',
  };
  private readonly counts: Plan['counts'] = {
    draft: 0,
    updated: 0,
    published: 0,
    legacyIds: 0,
    schedules: 0,
  };

  constructor(
    private readonly schema: Schema,
    private readonly uploadIds: Set<string>,
  ) {}

  private problem(kind: keyof typeof MESSAGES, recordId: string): void {
    let ids = this.found.get(kind);
    if (!ids) {
      ids = new Set();
      this.found.set(kind, ids);
    }
    ids.add(recordId);
  }

  /** Notes a unique field's value, in each locale, as this record's. */
  private claim(
    which: string,
    field: Field,
    value: unknown,
    recordId: string,
  ): void {
    const key = `${field.id}/${which}`;
    let owners = this.taken.get(key);
    if (!owners) {
      owners = new Map();
      this.taken.set(key, owners);
    }
    const values: [string, unknown][] = !field.localized
      ? [['', value]]
      : isObject(value)
        ? Object.entries(value)
        : [];
    for (const [locale, one] of values) {
      if (one === null || one === undefined || one === '') continue;
      const taken = `${locale}/${JSON.stringify(one)}`;
      const owner = owners.get(taken);
      if (owner === undefined) owners.set(taken, recordId);
      else if (owner !== recordId) this.problem('duplicate', recordId);
    }
  }

  add(line: RecordLine, where: PlannedRecord['where']): void {
    const { schema } = this;
    const model = modelOf(schema, line.current);
    if (!model || model.block) {
      this.problem('model', line.id);
      return;
    }
    if (model.singleton) {
      if (this.singletons.has(model.id)) this.problem('singleton', line.id);
      else this.singletons.set(model.id, line.id);
    }
    const meta = line.current.meta ?? {};
    const status = (meta.status ?? 'draft') as Status;
    this.counts[status]++;
    if (isLegacyId(line.id)) this.counts.legacyIds++;
    if (meta.publication_scheduled_at) this.counts.schedules++;
    if (meta.unpublishing_scheduled_at) this.counts.schedules++;
    if (
      (status !== 'draft' && meta.is_published_version_valid === false) ||
      (status !== 'published' &&
        meta.is_current_version_valid === false &&
        !(model.draftMode && model.draftSaving))
    )
      this.problem('invalid', line.id);

    const first = firstVersion(line);
    // Records are created from their first version and end as their current
    // one: a unique value has to be the record's alone in both.
    for (const field of model.fields)
      if (field.validators.unique !== undefined) {
        this.claim('first', field, first.attributes[field.apiKey], line.id);
        this.claim(
          'current',
          field,
          line.current.attributes[field.apiKey],
          line.id,
        );
      }
    const links = new Map<string, Set<string>>();
    // A block can be in one version only, or in both.
    const legacyBlocks = new Set<string>();
    for (const version of status === 'updated' ? [first, line.current] : [first]) {
      let blocks = 0;
      let deepest = 0;
      for (const field of model.fields) {
        const targets = new Set<string>();
        mapField(schema, field, version.attributes[field.apiKey], {
          record: (id) => {
            targets.add(id);
            if (!this.linked.has(id)) this.linked.set(id, line.id);
            return id;
          },
          block: (id, depth) => {
            if (isLegacyId(id)) legacyBlocks.add(id);
            blocks++;
            deepest = Math.max(deepest, depth);
            return id;
          },
          upload: (id) => {
            if (!this.uploadIds.has(id)) this.problem('upload', line.id);
            return id;
          },
        });
        if (version === first && targets.size) links.set(field.apiKey, targets);
      }
      if (blocks > this.largest.blocks)
        Object.assign(this.largest, { blocks, blocksIn: line.id });
      if (deepest > this.largest.depth)
        Object.assign(this.largest, { depth: deepest, depthIn: line.id });
    }

    this.counts.legacyIds += legacyBlocks.size;

    const { parent_id, position } = line.current.attributes;
    this.drafts.push({
      id: line.id,
      modelId: model.id,
      where,
      status,
      stage: typeof meta.stage === 'string' ? meta.stage : null,
      parentId: model.tree && typeof parent_id === 'string' ? parent_id : null,
      position:
        (model.tree || model.sortable) && typeof position === 'number'
          ? position
          : null,
      deferred: [],
      waitsFor: [],
      createdAt: String(meta.created_at ?? ''),
      links,
    });
  }

  finish(): Plan {
    const { drafts, schema } = this;
    const indexOf = new Map(drafts.map((draft, index) => [draft.id, index]));
    for (const [target, from] of this.linked)
      if (!indexOf.has(target)) this.problem('record', from);

    // What must exist first whatever the links say: the tree parent, and the
    // sibling before, so that siblings are created in their order.
    const fixed: number[][] = drafts.map(() => []);
    const siblings = new Map<string, number[]>();
    drafts.forEach((draft, index) => {
      if (draft.parentId !== null) {
        const parent = indexOf.get(draft.parentId);
        if (parent === undefined) this.problem('parent', draft.id);
        else fixed[index].push(parent);
      }
      if (draft.position !== null) {
        const key = `${draft.modelId}/${draft.parentId ?? ''}`;
        const group = siblings.get(key);
        if (group) group.push(index);
        else siblings.set(key, [index]);
      }
    });
    for (const group of siblings.values()) {
      group.sort(
        (a, b) =>
          (drafts[a].position ?? 0) - (drafts[b].position ?? 0) ||
          drafts[a].id.localeCompare(drafts[b].id),
      );
      for (let i = 1; i < group.length; i++) fixed[group[i]].push(group[i - 1]);
    }

    // Each record's link targets, split by whether the field can start empty.
    const required: number[][] = drafts.map(() => []);
    const optional: number[][] = drafts.map(() => []);
    drafts.forEach((draft, index) => {
      const fields = schema.models.get(draft.modelId)?.fields ?? [];
      for (const [apiKey, targets] of draft.links) {
        const field = fields.find((f) => f.apiKey === apiKey);
        const list = field && mustHaveValue(field) ? required : optional;
        for (const target of targets) {
          const to = indexOf.get(target);
          if (to !== undefined) list[index].push(to);
        }
      }
    });

    const position = new Int32Array(drafts.length);
    let placed = 0;
    for (const component of loops(drafts.length, (node) => [
      ...fixed[node],
      ...required[node],
      ...optional[node],
    ])) {
      // Inside a loop the older records go first, as far as the fixed order
      // and the required links allow.
      const inside = new Set(component);
      component.sort(
        (a, b) =>
          drafts[a].createdAt.localeCompare(drafts[b].createdAt) ||
          drafts[a].id.localeCompare(drafts[b].id),
      );
      const { order, stuck } = dependenciesFirst(component, (node) =>
        [...fixed[node], ...required[node]].filter((to) => inside.has(to)),
      );
      for (const node of stuck) this.problem('loop', drafts[node].id);
      for (const node of order) position[node] = placed++;
    }

    drafts.forEach((draft, index) => {
      const waits = new Set(fixed[index]);
      for (const [apiKey, targets] of draft.links) {
        const known = [...targets]
          .map((target) => indexOf.get(target))
          .filter((to): to is number => to !== undefined);
        // A link to a record created later (or to the record itself) cannot
        // be there at creation.
        if (known.some((to) => position[to] >= position[index]))
          draft.deferred.push(apiKey);
        else for (const to of known) waits.add(to);
      }
      draft.waitsFor = [...waits].map((to) => drafts[to].id);
    });

    // The API publishes a record only when what it links to, and its parent,
    // is published. It also keeps that true afterwards, so a dump where it
    // is not cannot be imported as it is.
    drafts.forEach((draft) => {
      if (draft.status === 'draft') return;
      const targets = [...draft.links.values()].flatMap((ids) => [...ids]);
      if (draft.parentId !== null) targets.push(draft.parentId);
      for (const target of targets) {
        const other = drafts[indexOf.get(target) ?? -1];
        if (
          other?.status === 'draft' &&
          schema.models.get(other.modelId)?.draftMode
        )
          this.problem('unpublished', draft.id);
      }
    });

    const records = drafts
      .map((draft, index) => ({ draft, at: position[index] }))
      .sort((a, b) => a.at - b.at)
      .map(({ draft: { createdAt, links, ...record } }) => record);
    const problems = [...this.found].map(([kind, ids]) => ({
      message:
        ids.size === 1
          ? `1 record ${MESSAGES[kind][0]}.`
          : `${ids.size} records ${MESSAGES[kind][1]}.`,
      count: ids.size,
      examples: [...ids].slice(0, 5),
    }));
    return { records, problems, counts: this.counts, largest: this.largest };
  }
}

/**
 * Groups nodes that depend on each other in a loop (Tarjan's strongly
 * connected components), a lone node being its own group. The groups come
 * out with every group after the ones it depends on.
 */
function loops(count: number, edges: (node: number) => number[]): number[][] {
  const index = new Int32Array(count).fill(-1);
  const low = new Int32Array(count);
  const onStack = new Uint8Array(count);
  const stack: number[] = [];
  const groups: number[][] = [];
  let next = 0;
  const enter = (node: number, work: [number, number[], number][]) => {
    index[node] = low[node] = next++;
    stack.push(node);
    onStack[node] = 1;
    work.push([node, edges(node), 0]);
  };
  for (let root = 0; root < count; root++) {
    if (index[root] !== -1) continue;
    const work: [node: number, out: number[], at: number][] = [];
    enter(root, work);
    while (work.length) {
      const frame = work[work.length - 1];
      const [node, out] = frame;
      if (frame[2] < out.length) {
        const to = out[frame[2]++];
        if (index[to] === -1) enter(to, work);
        else if (onStack[to]) low[node] = Math.min(low[node], index[to]);
        continue;
      }
      work.pop();
      const parent = work[work.length - 1]?.[0];
      if (parent !== undefined) low[parent] = Math.min(low[parent], low[node]);
      if (low[node] !== index[node]) continue;
      const group: number[] = [];
      let member: number;
      do {
        member = stack.pop() as number;
        onStack[member] = 0;
        group.push(member);
      } while (member !== node);
      groups.push(group);
    }
  }
  return groups;
}

/**
 * Orders nodes so each comes after the ones it needs, keeping the given
 * order otherwise. `stuck` lists nodes that need each other in a loop.
 */
function dependenciesFirst(
  nodes: number[],
  needs: (node: number) => number[],
): { order: number[]; stuck: number[] } {
  const state = new Map<number, 'open' | 'done'>();
  const order: number[] = [];
  const stuck = new Set<number>();
  for (const start of nodes) {
    if (state.has(start)) continue;
    const work: [node: number, out: number[], at: number][] = [
      [start, needs(start), 0],
    ];
    state.set(start, 'open');
    while (work.length) {
      const frame = work[work.length - 1];
      const [node, out] = frame;
      if (frame[2] < out.length) {
        const to = out[frame[2]++];
        if (!state.has(to)) {
          state.set(to, 'open');
          work.push([to, needs(to), 0]);
        } else if (state.get(to) === 'open') {
          stuck.add(node);
          stuck.add(to);
        }
        continue;
      }
      work.pop();
      state.set(node, 'done');
      order.push(node);
    }
  }
  return { order, stuck: [...stuck] };
}
