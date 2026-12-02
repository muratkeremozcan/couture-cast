// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
/**
 * Story CC-8.5: helpers for optic-accepted-change-guard.spec.ts. An operation Optic skips
 * (`x-optic-accepted-change`, honored by `optic.dev.yml`) is pinned by its fully resolved shape:
 * every `$ref` inlined, and the security schemes it names attached, so any change to what the
 * operation accepts or answers changes the resolved object and fails the pin.
 */

export const OPTIC_ACCEPTED_CHANGE = 'x-optic-accepted-change'

export const HTTP_METHODS = [
  'get',
  'put',
  'post',
  'patch',
  'delete',
  'head',
  'options',
  'trace',
] as const

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

export type OpenApiLike = {
  paths?: Record<string, Record<string, unknown> | undefined>
  components?: Record<string, Record<string, unknown> | undefined>
}

/** `#/components/<kind>/<name>` to its node, or a thrown error for a reference that does not resolve. */
function lookup(document: OpenApiLike, ref: string): Json {
  const match = /^#\/components\/([^/]+)\/([^/]+)$/.exec(ref)
  const node = match ? document.components?.[match[1]!]?.[match[2]!] : undefined
  if (node === undefined) throw new Error(`Unresolvable $ref ${ref}`)
  return node as Json
}

/** The node with every `$ref` replaced by its target, recursively; a cycle is refused. */
export function resolveRefs(
  document: OpenApiLike,
  node: Json,
  trail: string[] = []
): Json {
  if (Array.isArray(node)) return node.map((item) => resolveRefs(document, item, trail))
  if (node === null || typeof node !== 'object') return node
  const ref = node.$ref
  if (typeof ref === 'string') {
    if (trail.includes(ref))
      throw new Error(`Cyclic $ref ${[...trail, ref].join(' -> ')}`)
    const siblings = Object.fromEntries(
      Object.entries(node).filter(([key]) => key !== '$ref')
    )
    const target = resolveRefs(document, lookup(document, ref), [...trail, ref])
    // A sibling beside a $ref (a description) is kept, so it is pinned too.
    return Object.keys(siblings).length > 0
      ? { $resolved: target, ...(resolveRefs(document, siblings, trail) as object) }
      : target
  }
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, resolveRefs(document, value, trail)])
  )
}

/**
 * The operation at `path` and `method`, fully resolved: request body, parameters, every response
 * status with its body, the extension itself, and the security schemes its `security` names.
 */
export function resolveOperation(
  document: OpenApiLike,
  path: string,
  method: string
): Json {
  const operation = document.paths?.[path]?.[method] as Json | undefined
  if (!operation || typeof operation !== 'object' || Array.isArray(operation))
    throw new Error(`No operation ${method.toUpperCase()} ${path}`)
  const security = (operation.security ?? []) as Record<string, unknown>[]
  const schemes = [
    ...new Set(security.flatMap((requirement) => Object.keys(requirement))),
  ].sort()
  return {
    operation: resolveRefs(document, operation),
    securitySchemes: Object.fromEntries(
      schemes.map((name) => [
        name,
        lookup(document, `#/components/securitySchemes/${name}`),
      ])
    ),
  }
}

/** Every operation carrying the accepted-change extension, as `METHOD path` to its value. */
export function acceptedChangeOperations(document: OpenApiLike): Record<string, unknown> {
  const marked: Record<string, unknown> = {}
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const operation = item?.[method] as Record<string, unknown> | undefined
      if (operation && OPTIC_ACCEPTED_CHANGE in operation)
        marked[`${method.toUpperCase()} ${path}`] = operation[OPTIC_ACCEPTED_CHANGE]
    }
  }
  return marked
}
