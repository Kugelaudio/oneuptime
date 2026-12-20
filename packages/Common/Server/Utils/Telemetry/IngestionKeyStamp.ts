import { JSONObject, JSONValue } from "../../../Types/JSON";

/*
 * The attribute that names the ingestion key that authenticated a log row.
 *
 * WHY THIS EXISTS: an ingestion key authenticates its project and nothing
 * else - it does not restrict the sender, the signal or the service. Any key
 * of a project can therefore write any attribute, so a log row cannot prove
 * which collector produced it. An alarm that must only fire on records from
 * one pipeline (Kugelaudio's edge flood alarms read gateway-stamped NGF
 * records) needs a provenance field the payload cannot set: this one. The
 * ingest worker writes it from the key it authenticated, and every log
 * writer removes any copy the payload brought along, so a stored value is
 * always the server's own.
 */
export const INGESTION_KEY_ATTRIBUTE: string = "oneuptime.ingestion_key.id";

const RESERVED_SUFFIX: string = `.${INGESTION_KEY_ATTRIBUTE}`;

/*
 * True for every spelling of the attribute a payload can produce once it is
 * flattened: the bare key, the `resource.` and `scope.` prefixed ones, and a
 * nested map such as `{ oneuptime: { ingestion_key: { id } } }` under any
 * parent. Case-folded, so no consumer that compares case-insensitively can be
 * handed a forged near-twin either.
 */
export function isReservedIngestionKeyAttribute(key: string): boolean {
  const folded: string = key.toLowerCase();
  return folded === INGESTION_KEY_ATTRIBUTE || folded.endsWith(RESERVED_SUFFIX);
}

/*
 * Make a finished log row's provenance the server's own, in place.
 *
 * Removes every reserved spelling from `row.attributes` and `row.attributeKeys`,
 * then, when `ingestionKeyId` is given, stamps it. Call it last, after scrub
 * rules and pipelines, right before the row is buffered for insert: anything
 * that runs later could otherwise reintroduce a copy.
 *
 * `ingestionKeyId` is null on every path that has no authenticated ingestion
 * key to name (Fluent, syslog, probe-relayed and SNMP rows, sample data): those
 * rows carry no stamp at all, never a client's.
 *
 * Returns the number of client-supplied copies removed.
 */
export function applyIngestionKeyStamp(
  row: JSONObject,
  ingestionKeyId: string | null,
): number {
  let removed: number = 0;
  let attributes: JSONValue | undefined = row["attributes"];

  if (
    !attributes ||
    typeof attributes !== "object" ||
    Array.isArray(attributes)
  ) {
    attributes = {};
    row["attributes"] = attributes;
  }

  const attributeMap: JSONObject = attributes as JSONObject;

  for (const key of Object.keys(attributeMap)) {
    if (isReservedIngestionKeyAttribute(key)) {
      delete attributeMap[key];
      removed++;
    }
  }

  const keys: JSONValue | undefined = row["attributeKeys"];
  const attributeKeys: Array<string> = Array.isArray(keys)
    ? (keys as Array<JSONValue>).filter((key: JSONValue): key is string => {
        return typeof key === "string" && !isReservedIngestionKeyAttribute(key);
      })
    : Object.keys(attributeMap).sort();

  if (ingestionKeyId) {
    attributeMap[INGESTION_KEY_ATTRIBUTE] = ingestionKeyId;
    attributeKeys.push(INGESTION_KEY_ATTRIBUTE);
  }

  row["attributeKeys"] = attributeKeys;
  return removed;
}
