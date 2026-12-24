'use strict';

// A group is a household: its members share one recipe book and plan one menu.
// Friends outside it get copies of recipes through /groups share, never access.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True when userId belongs to the group. Other read failures propagate, so an
 * S3 outage is reported as an error rather than as "not a member".
 */
async function isHouseholdMember(s3Get, userId, groupId) {
  if (!userId || !UUID_RE.test(groupId || '')) return false;
  let info;
  try {
    info = await s3Get(`groups/${groupId}/info.json`);
  } catch (err) {
    if (err.name === 'NoSuchKey') return false;
    throw err;
  }
  return (info?.members || []).some((m) => m.userId === userId);
}

module.exports = { isHouseholdMember };
