const Like = require('../models/Like');
const { parsePositiveIntId } = require('../utils/validation');

/**
 * Factory for idempotent like / unlike Express handlers on any content type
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

  return { like, unlike };
}

module.exports = {
  createLikeHandlers
};
