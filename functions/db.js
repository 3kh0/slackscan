import pgPromise from "pg-promise";
import log from "./logger.js";

const pgp = pgPromise();

const db = pgp(
  process.env.DATABASE_URL ||
    "postgres://slackscan:slackscanpass@localhost:5432/slackscan"
);

export async function testDb() {
  try {
    const r = await db.one("SELECT NOW() as time");
    log.db(`tapped in ${r.time}`);
    return true;
  } catch (e) {
    log.error(`db fail ${e.message}`);
    return false;
  }
}

export function getTime() {
  return Math.floor(Date.now() / 1000);
}

export async function recordAnsweredQueries(timestamps) {
  await db.tx(async (t) => {
    await t.none(
      "INSERT INTO answered_queries (answered_at) SELECT unnest($1::timestamptz[])",
      [timestamps]
    );
    await t.none("DELETE FROM answered_queries WHERE answered_at < NOW() - INTERVAL '168 hours'");
  });
}

export async function getAnsweredQueriesCount() {
  const row = await db.one(
    `SELECT COUNT(*) AS count FROM answered_queries
     WHERE answered_at >= NOW() - INTERVAL '168 hours' AND answered_at <= NOW()`
  );
  return Number(row.count);
}

export async function getCh(uid) {
  try {
    const u = await db.oneOrNone(
      "SELECT channels FROM users WHERE slack_uid = $1",
      [uid]
    );

    if (!u) return [];

    return u.channels.map((ch) => ch[0]);
  } catch (e) {
    log.error(`fail on getting channels for ${uid}: ${e.message}`);
    return [];
  }
}

export async function getUserData(uid) {
  try {
    const u = await db.oneOrNone(
      "SELECT channels, opted_out FROM users WHERE slack_uid = $1",
      [uid]
    );

    if (!u) return { channels: [], optedOut: false };

    return {
      channels: u.channels?.map((ch) => ch[0]) || [],
      optedOut: u.opted_out || false,
    };
  } catch (e) {
    log.error(`fail on getting user data for ${uid}: ${e.message}`);
    return { channels: [], optedOut: false };
  }
}

export async function getChRespectingPrivacy(uid) {
  try {
    const isOptedOut = await getUserOptOutStatus(uid);
    if (isOptedOut) {
      return [];
    }
    return await getCh(uid);
  } catch (e) {
    log.error(
      `gdpr complaint ${uid}: ${e.message}`
    );
    return [];
  }
}

export async function updateCh(chId, memberIds) {
  try {
    const ts = getTime();
    const uids = [...new Set(memberIds)];

    if (uids.length > 0) {
      // one round trip for the whole chunk, only appends to users that don't
      // already have this channel so re-scans stay no-ops
      await db.none(
        `
        INSERT INTO users (slack_uid, channels)
        SELECT DISTINCT u, jsonb_build_array(jsonb_build_array(to_jsonb($2::text), to_jsonb($3::bigint)))
        FROM unnest($1::text[]) AS u
        ON CONFLICT (slack_uid) DO UPDATE
        SET channels = users.channels || jsonb_build_array(jsonb_build_array(to_jsonb($2::text), to_jsonb($3::bigint)))
        WHERE NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(users.channels) e WHERE e->>0 = $2
        )
      `,
        [uids, chId, ts]
      );
    }

    await markScanned(chId);
    return true;
  } catch (e) {
    log.error(`Error updating members for channel ${chId}: ${e.message}`);
    return false;
  }
}

export async function addChannel(chId, chName, isPrivate = false) {
  try {
    const ts = getTime();
    await db.none(
      `
      INSERT INTO channels (channel_id, channel_name, last_scanned, last_members_update, is_private)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (channel_id) 
      DO UPDATE SET 
        channel_name = $2,
        is_private = $5
    `,
      [chId, chName, ts, null, isPrivate]
    );
    return true;
  } catch (e) {
    log.error(`fail adding ${chId} to db: ${e.message}`);
    return false;
  }
}

export async function markScanned(chId) {
  try {
    const ts = getTime();
    await db.none(
      `
      UPDATE channels 
      SET last_scanned = $1, last_members_update = $1
      WHERE channel_id = $2
    `,
      [ts, chId]
    );
    return true;
  } catch (e) {
    log.error(`fail updating scan time for channel ${chId}: ${e.message}`);
    return false;
  }
}

export async function markChannelDeleted(chId) {
  try {
    await db.none(
      `
      UPDATE channels 
      SET last_members_update = $1, is_private = true
      WHERE channel_id = $2
    `,
      [getTime(), chId]
    );
    return true;
  } catch (e) {
    log.error(`Error marking channel ${chId} as deleted: ${e.message}`);
    return false;
  }
}

// scanBatch only ever needed the counts, not all 13k rows
export async function countChannels() {
  try {
    const r = await db.one("SELECT count(*)::int AS n FROM channels");
    return r.n;
  } catch (e) {
    log.error(`fail counting channels: ${e.message}`);
    return 0;
  }
}

export async function countStale(cutoff) {
  try {
    const r = await db.one(
      `
      SELECT count(*)::int AS n FROM channels
      WHERE last_members_update IS NULL OR last_members_update < $1
    `,
      [cutoff]
    );
    return r.n;
  } catch (e) {
    log.error(`fail counting stale channels: ${e.message}`);
    return 0;
  }
}

export async function listAll() {
  try {
    return await db.manyOrNone("SELECT * FROM channels ORDER BY last_scanned");
  } catch (e) {
    log.error(`fail getting all channels: ${e.message}`);
    return [];
  }
}

export async function listOldest(limit = 100) {
  try {
    const cutoffTime = getTime() - 21600; // 6h
    const recentTime = getTime() - 300; // 5m

    return await db.manyOrNone(
      `
      SELECT * FROM channels 
      WHERE 
        (last_members_update IS NULL OR last_members_update < $2)
        AND NOT (
          last_members_update > $3 AND is_private = true
        )
      ORDER BY last_members_update ASC NULLS FIRST
      LIMIT $1
    `,
      [limit, cutoffTime, recentTime]
    );
  } catch (e) {
    log.error(`fail getting oldest channels for update: ${e.message}`);
    return [];
  }
}

export async function getStats() {
  try {
    return await db.one(
      `
      SELECT
        (SELECT COUNT(*) FROM channels) AS channels,
        (SELECT COUNT(*) FROM channels WHERE is_private) AS private_channels,
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM users WHERE opted_out) AS opted_out,
        (SELECT MAX(last_scanned) FROM channels) AS last_scanned
    `
    );
  } catch (e) {
    log.error(`fail getting stats: ${e.message}`);
    return null;
  }
}

export async function getChannelsByIds(ids) {
  try {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    return await db.manyOrNone(
      "SELECT channel_id, channel_name, is_private FROM channels WHERE channel_id IN ($1:csv)",
      [ids]
    );
  } catch (e) {
    log.error(`fail getting channels by ids: ${e.message}`);
    return [];
  }
}

export async function setUserOptOut(uid, optedOut = true) {
  try {
    const u = await db.oneOrNone("SELECT * FROM users WHERE slack_uid = $1", [
      uid,
    ]);

    if (u) {
      await db.none("UPDATE users SET opted_out = $1 WHERE slack_uid = $2", [
        optedOut,
        uid,
      ]);
    } else {
      await db.none(
        "INSERT INTO users (slack_uid, channels, opted_out) VALUES ($1, $2::jsonb, $3)",
        [uid, JSON.stringify([]), optedOut]
      );
    }
    return true;
  } catch (e) {
    log.error(`fail setting opt-out status for user ${uid}: ${e.message}`);
    return false;
  }
}

export async function getUserOptOutStatus(uid) {
  try {
    const u = await db.oneOrNone(
      "SELECT opted_out FROM users WHERE slack_uid = $1",
      [uid]
    );
    return u ? u.opted_out : false;
  } catch (e) {
    log.error(`fail getting opt-out status for user ${uid}: ${e.message}`);
    return false;
  }
}
