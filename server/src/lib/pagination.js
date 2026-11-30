const { z } = require("zod");

const MAX_PAGE_SIZE = 100;

/** Shared query schema for list endpoints: ?page=&pageSize=&q=&sort=&order= */
function listQuerySchema(sortable, extra = {}) {
  return z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
    q: z.string().trim().max(100).optional().default(""),
    sort: z.enum(sortable).default(sortable[0]),
    order: z.enum(["asc", "desc"]).default("asc"),
    ...extra,
  });
}

/** Escape LIKE wildcards so user input is matched literally. */
function likeTerm(q) {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function pageMeta({ page, pageSize }, total) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

module.exports = { listQuerySchema, likeTerm, pageMeta, MAX_PAGE_SIZE };
