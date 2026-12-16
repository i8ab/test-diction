/**
 * Whether a bulk delete must be refused because it would empty the collection.
 *
 * The dictionary is shared and every device recomputes deletes from its own
 * local list. A device that boots before its words load sees an empty list and
 * computes "delete everything", which emptied a populated dictionary. The
 * client has its own guard; this one holds at the server, where no client bug
 * can get past it. Only the delete-all confirmation sets allowEmpty.
 */
export function bulkDeleteEmptiesCollection({ totalRows, removableRows, allowEmpty }) {
  const total = Number(totalRows) || 0;
  const removable = Number(removableRows) || 0;
  if (allowEmpty === true) return false;
  if (total <= 0) return false;
  return removable >= total;
}
