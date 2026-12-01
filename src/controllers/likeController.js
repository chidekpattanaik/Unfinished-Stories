const Like = require('../models/Like');
const { parsePositiveIntId, parsePagination } = require('../utils/validation');

const LABELS = {
  writing: 'Writing',
  story: 'Story',
  ending: 'Ending'
};

/**
 * Factory for idempotent like / unlike / likers Express handlers on any content type
 * ('writing', 'story', or 'ending').
 */
function createLikeHandlers(contentType, label) {
  const like = async (req, res) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      if (!id) {
        return res.status(400).json({ success: false, message: `Invalid ${label} ID.` });
      }
      const result = await Like.like(contentType, id, req.user.id);
      if (!result) {
        return res.status(404).json({ success: false, message: `${label} not found.` });
      }
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      console.error(`Error liking ${label}:`, err);
      return res.status(500).json({
        success: false,
        message: `Server error liking ${label}.`,
        error: err.message
      });
    }
  };

  const unlike = async (req, res) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      if (!id) {
        return res.status(400).json({ success: false, message: `Invalid ${label} ID.` });
      }
      const result = await Like.unlike(contentType, id, req.user.id);
      if (!result) {
        return res.status(404).json({ success: false, message: `${label} not found.` });
      }
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      console.error(`Error unliking ${label}:`, err);
      return res.status(500).json({
        success: false,
        message: `Server error unliking ${label}.`,
        error: err.message
      });
    }
  };

  const getLikers = async (req, res) => {
    try {
      const id = parsePositiveIntId(req.params.id);
      if (!id) {
        return res.status(400).json({ success: false, message: `Invalid ${label} ID.` });
      }
      const { limit, offset, error } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 });
      if (error) {
        return res.status(400).json({ success: false, message: error });
      }
      const result = await Like.getLikers(contentType, id, { limit, offset });
      if (!result) {
        return res.status(404).json({ success: false, message: `${label} not found.` });
      }
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      console.error(`Error fetching likers for ${label}:`, err);
      return res.status(500).json({
        success: false,
        message: `Server error retrieving likes for ${label}.`,
        error: err.message
      });
    }
  };

  return { like, unlike, getLikers };
}

/**
 * Unified endpoint handler: GET /api/likes/:contentType/:id
 */
const getLikersByType = async (req, res) => {
  const { contentType } = req.params;
  if (!Like.VALID_CONTENT_TYPES.includes(contentType)) {
    return res.status(400).json({
      success: false,
      message: "Unsupported content type. Must be 'writing', 'story', or 'ending'."
    });
  }
  const { getLikers } = createLikeHandlers(contentType, LABELS[contentType]);
  return getLikers(req, res);
};

module.exports = {
  createLikeHandlers,
  getLikersByType
};
