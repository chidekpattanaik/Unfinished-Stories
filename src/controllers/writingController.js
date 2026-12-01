const Writing = require('../models/Writing');
const {
  WRITING_TYPES,
  parsePositiveIntId,
  parsePagination,
  validateCoupletPayload
} = require('../utils/validation');

function getWritingLabel(type) {
  if (type === 'poetry') return 'Poem';
  if (type === 'couplet') return 'Couplet';
  return 'Short story';
}

/**
 * Create a new short story, poem, or couplet
 * Kept separate from unfinished stories
 */
const createWriting = async (req, res) => {
  try {
    const { title, content, line1, line2, type } = req.body;
    const userId = req.user.id;

    if (!type || !WRITING_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Writing type must be 'short_story', 'poetry', or 'couplet'."
      });
    }

    const normalizedTitle = typeof title === 'string' ? title.trim() : '';
    if (type !== 'couplet' && !normalizedTitle) {
      return res.status(400).json({
        success: false,
        message: 'Title is required.'
      });
    }

    let normalizedContent = '';
    if (type === 'couplet') {
      const coupletCheck = validateCoupletPayload({ line1, line2, content });
      if (coupletCheck.error) {
        return res.status(400).json({
          success: false,
          message: coupletCheck.error
        });
      }
      normalizedContent = coupletCheck.content;
    } else {
      if (!content || !String(content).trim()) {
        return res.status(400).json({
          success: false,
          message: 'Content is required.'
        });
      }
      normalizedContent = String(content).trim();
    }

    const writing = await Writing.create({
      title: normalizedTitle,
      content: normalizedContent,
      type,
      user_id: userId
    });

    return res.status(201).json({
      success: true,
      message: `${getWritingLabel(type)} published successfully.`,
      writing
    });
  } catch (err) {
    console.error('Error creating writing:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error creating writing.',
      error: err.message
    });
  }
};

/**
 * Retrieve all writings (can filter by type: 'short_story', 'poetry', or 'couplet')
 */
const getAllWritings = async (req, res) => {
  try {
    const { type } = req.query;

    if (type && !WRITING_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Filter 'type' must be 'short_story', 'poetry', or 'couplet'."
      });
    }

    const { limit, offset, error } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    const writings = await Writing.findAll({
      type: type || null,
      limit,
      offset
    });

    return res.status(200).json({
      success: true,
      count: writings.length,
      writings
    });
  } catch (err) {
    console.error('Error fetching writings:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving writings.',
      error: err.message
    });
  }
};

/**
 * Retrieve a single writing by ID
 */
const getWritingById = async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid writing ID.'
      });
    }

    const viewerUserId = req.user ? req.user.id : null;
    const writing = await Writing.findById(id, viewerUserId);
    if (!writing) {
      return res.status(404).json({
        success: false,
        message: `Writing with ID ${id} not found.`
      });
    }

    return res.status(200).json({
      success: true,
      writing
    });
  } catch (err) {
    console.error('Error fetching writing by ID:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving writing.',
      error: err.message
    });
  }
};

/**
 * Retrieve recent short stories
 */
const getRecentShortStories = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const stories = await Writing.findRecent({ type: 'short_story', limit });

    return res.status(200).json({
      success: true,
      count: stories.length,
      short_stories: stories
    });
  } catch (err) {
    console.error('Error fetching recent short stories:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving recent short stories.',
      error: err.message
    });
  }
};

/**
 * Retrieve recent poetry
 */
const getRecentPoetry = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const poems = await Writing.findRecent({ type: 'poetry', limit });

    return res.status(200).json({
      success: true,
      count: poems.length,
      poetry: poems
    });
  } catch (err) {
    console.error('Error fetching recent poetry:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving recent poetry.',
      error: err.message
    });
  }
};

/**
 * Retrieve recent couplets
 */
const getRecentCouplets = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const couplets = await Writing.findRecent({ type: 'couplet', limit });

    return res.status(200).json({
      success: true,
      count: couplets.length,
      couplets
    });
  } catch (err) {
    console.error('Error fetching recent couplets:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving recent couplets.',
      error: err.message
    });
  }
};

/**
 * Update a short story, poem, or couplet (ownership check enforced)
 */
const updateWriting = async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid writing ID.'
      });
    }
    const userId = req.user.id;
    const { title, content, line1, line2, type } = req.body;

    const viewerUserId = req.user ? req.user.id : null;
    const writing = await Writing.findById(id, viewerUserId);
    if (!writing) {
      return res.status(404).json({
        success: false,
        message: `Writing with ID ${id} not found.`
      });
    }

    // Ownership check
    if (writing.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to edit this writing.'
      });
    }

    if (type !== undefined && !WRITING_TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Writing type must be 'short_story', 'poetry', or 'couplet'."
      });
    }

    const effectiveType = type || writing.type;

    let normalizedTitle;
    if (title !== undefined) {
      normalizedTitle = typeof title === 'string' ? title.trim() : '';
      if (effectiveType !== 'couplet' && !normalizedTitle) {
        return res.status(400).json({
          success: false,
          message: 'Title cannot be empty.'
        });
      }
    }

    let normalizedContent = content;
    const hasCoupletInputs = line1 !== undefined || line2 !== undefined;
    if (effectiveType === 'couplet') {
      if (content !== undefined || hasCoupletInputs || type === 'couplet') {
        const coupletCheck = validateCoupletPayload({
          line1,
          line2,
          content: content !== undefined ? content : writing.content
        });
        if (coupletCheck.error) {
          return res.status(400).json({
            success: false,
            message: coupletCheck.error
          });
        }
        normalizedContent = coupletCheck.content;
      }
    } else if (content !== undefined) {
      if (!String(content).trim()) {
        return res.status(400).json({
          success: false,
          message: 'Content cannot be empty.'
        });
      }
      normalizedContent = String(content).trim();
    }

    const updated = await Writing.update(id, {
      title: normalizedTitle,
      content: normalizedContent,
      type
    });

    return res.status(200).json({
      success: true,
      message: `${getWritingLabel(updated.type)} updated successfully.`,
      writing: updated
    });
  } catch (err) {
    console.error('Error updating writing:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error updating writing.',
      error: err.message
    });
  }
};

/**
 * Delete a short story or poem (ownership check enforced)
 */
const deleteWriting = async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid writing ID.'
      });
    }
    const userId = req.user.id;

    const viewerUserId = req.user ? req.user.id : null;
    const writing = await Writing.findById(id, viewerUserId);
    if (!writing) {
      return res.status(404).json({
        success: false,
        message: `Writing with ID ${id} not found.`
      });
    }

    // Ownership check
    if (writing.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to delete this writing.'
      });
    }

    await Writing.delete(id);

    return res.status(200).json({
      success: true,
      message: `${getWritingLabel(writing.type)} deleted successfully.`
    });
  } catch (err) {
    console.error('Error deleting writing:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error deleting writing.',
      error: err.message
    });
  }
};

const { createLikeHandlers } = require('./likeController');
const { like: likeWriting, unlike: unlikeWriting, getLikers: getWritingLikers } = createLikeHandlers('writing', 'Writing');

module.exports = {
  createWriting,
  getAllWritings,
  getWritingById,
  getRecentShortStories,
  getRecentPoetry,
  getRecentCouplets,
  updateWriting,
  deleteWriting,
  likeWriting,
  unlikeWriting,
  getWritingLikers
};
