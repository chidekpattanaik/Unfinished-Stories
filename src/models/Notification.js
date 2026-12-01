const { runQuery, getRow, getAllRows, isPostgres } = require('../config/database');
const { parsePositiveIntId } = require('../utils/validation');

function buildLikeMessage(actorUsername, contentSubtype) {
  const name = actorUsername || 'Someone';
  switch (contentSubtype) {
    case 'poetry':
      return `${name} liked your poem.`;
    case 'short_story':
      return `${name} liked your story.`;
    case 'couplet':
      return `${name} liked your couplet.`;
    case 'unfinished_story':
      return `${name} liked your unfinished story.`;
    case 'continuation':
      return `${name} liked your continuation.`;
    default:
      return `${name} liked your work.`;
  }
}

function buildContinuationMessage(actorUsername, storyTitle) {
  const name = actorUsername || 'Someone';
  if (storyTitle && String(storyTitle).trim()) {
    return `${name} continued your unfinished story '${String(storyTitle).trim()}'.`;
  }
  return `${name} continued your unfinished story.`;
}

function formatNotificationRow(row) {
  if (!row) return null;
  const message = row.type === 'continuation'
    ? buildContinuationMessage(row.actor_username, row.content_title)
    : buildLikeMessage(row.actor_username, row.content_subtype);

  return {
    id: Number(row.id),
    recipient_id: Number(row.recipient_id),
    actor_id: Number(row.actor_id),
    actor_username: row.actor_username,
    type: row.type,
    content_type: row.content_type,
    content_subtype: row.content_subtype,
    content_id: Number(row.content_id),
    parent_story_id: row.parent_story_id ? Number(row.parent_story_id) : null,
    content_title: row.content_title || null,
    message,
    is_read: Boolean(Number(row.is_read) || row.is_read === true),
    created_at: row.created_at
  };
}

class Notification {
  /**
   * Idempotently create a like notification (skips self-likes and duplicates).
   * Accepts an optional transaction runner `tx`.
   */
  static async createLikeNotification({
    recipientId,
    actorId,
    contentType,
    contentSubtype,
    contentId,
    parentStoryId = null
  }, tx = null) {
    const recipient = parsePositiveIntId(recipientId);
    const actor = parsePositiveIntId(actorId);
    const cid = parsePositiveIntId(contentId);
    const parentId = parentStoryId ? parsePositiveIntId(parentStoryId) : null;

    // Never notify on invalid IDs or self-likes
    if (!recipient || !actor || !cid || recipient === actor) {
      return null;
    }

    const runner = tx ? tx.runQuery : runQuery;

    if (isPostgres) {
      await runner(
        `INSERT INTO notifications
           (recipient_id, actor_id, type, content_type, content_subtype, content_id, parent_story_id)
         VALUES (?, ?, 'like', ?, ?, ?, ?)
         ON CONFLICT (recipient_id, actor_id, type, content_type, content_id) DO NOTHING`,
        [recipient, actor, contentType, contentSubtype, cid, parentId]
      );
    } else {
      await runner(
        `INSERT OR IGNORE INTO notifications
           (recipient_id, actor_id, type, content_type, content_subtype, content_id, parent_story_id)
         VALUES (?, ?, 'like', ?, ?, ?, ?)`,
        [recipient, actor, contentType, contentSubtype, cid, parentId]
      );
    }

    return true;
  }

  /**
   * Idempotently create a continuation-submission notification for the original story author.
   * Skips self-continuations and duplicate inserts.
   */
  static async createContinuationNotification({
    recipientId,
    actorId,
    endingId,
    storyId
  }, tx = null) {
    const recipient = parsePositiveIntId(recipientId);
    const actor = parsePositiveIntId(actorId);
    const eid = parsePositiveIntId(endingId);
    const sid = parsePositiveIntId(storyId);

    if (!recipient || !actor || !eid || !sid || recipient === actor) {
      return null;
    }

    const runner = tx ? tx.runQuery : runQuery;

    if (isPostgres) {
      await runner(
        `INSERT INTO notifications
           (recipient_id, actor_id, type, content_type, content_subtype, content_id, parent_story_id)
         VALUES (?, ?, 'continuation', 'ending', 'continuation', ?, ?)
         ON CONFLICT (recipient_id, actor_id, type, content_type, content_id) DO NOTHING`,
        [recipient, actor, eid, sid]
      );
    } else {
      await runner(
        `INSERT OR IGNORE INTO notifications
           (recipient_id, actor_id, type, content_type, content_subtype, content_id, parent_story_id)
         VALUES (?, ?, 'continuation', 'ending', 'continuation', ?, ?)`,
        [recipient, actor, eid, sid]
      );
    }

    return true;
  }

  /**
   * Retrieve recent notifications for a user along with unread count.
   */
  static async findForRecipient(recipientId, limit = 50) {
    const uid = parsePositiveIntId(recipientId);
    if (!uid) return { notifications: [], unread_count: 0 };

    const rows = await getAllRows(
      `SELECT
         n.id,
         n.recipient_id,
         n.actor_id,
         u.username AS actor_username,
         n.type,
         n.content_type,
         n.content_subtype,
         n.content_id,
         n.parent_story_id,
         n.is_read,
         n.created_at,
         COALESCE(w.title, s.title, ps.title) AS content_title
       FROM notifications n
       JOIN users u ON n.actor_id = u.id
       LEFT JOIN writings w ON n.content_type = 'writing' AND n.content_id = w.id
       LEFT JOIN stories s ON n.content_type = 'story' AND n.content_id = s.id
       LEFT JOIN stories ps ON n.content_type = 'ending' AND n.parent_story_id = ps.id
       WHERE n.recipient_id = ?
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT ?`,
      [uid, limit]
    );

    const unreadFalse = isPostgres ? 'FALSE' : '0';
    const unreadRow = await getRow(
      `SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND is_read = ${unreadFalse}`,
      [uid]
    );

    return {
      notifications: rows.map(formatNotificationRow),
      unread_count: Number(unreadRow?.count) || 0
    };
  }

  /**
   * Mark all (or a specific notification) as read for a recipient.
   */
  static async markAsRead(recipientId, notificationId = null) {
    const uid = parsePositiveIntId(recipientId);
    if (!uid) return { unread_count: 0 };

    const trueLit = isPostgres ? 'TRUE' : '1';
    const falseLit = isPostgres ? 'FALSE' : '0';

    if (notificationId !== null && notificationId !== undefined) {
      const nid = parsePositiveIntId(notificationId);
      if (!nid) return null;
      await runQuery(
        `UPDATE notifications SET is_read = ${trueLit} WHERE id = ? AND recipient_id = ?`,
        [nid, uid]
      );
    } else {
      await runQuery(
        `UPDATE notifications SET is_read = ${trueLit} WHERE recipient_id = ? AND is_read = ${falseLit}`,
        [uid]
      );
    }

    const unreadRow = await getRow(
      `SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND is_read = ${falseLit}`,
      [uid]
    );

    return { unread_count: Number(unreadRow?.count) || 0 };
  }
}

module.exports = Notification;
