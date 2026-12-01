const Ending = require('../models/Ending');
const Story = require('../models/Story');
const Notification = require('../models/Notification');
const { parsePositiveIntId } = require('../utils/validation');

/**
 * Toggle like on a continuation (idempotent POST = add, DELETE = remove)
 */
const likeEnding = async (req, res) => {
  try {
    const endingId = parsePositiveIntId(req.params.id);
    if (!endingId) {
      return res.status(400).json({ success: false, message: 'Invalid ending ID.' });
    }
    const result = await Ending.likeEnding(endingId, req.user.id);
    if (!result) {
      return res.status(404).json({ success: false, message: 'Ending not found.' });
    }
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error('Error liking ending:', err);
    return res.status(500).json({ success: false, message: 'Server error liking ending.', error: err.message });
  }
};

const unlikeEnding = async (req, res) => {
  try {
    const endingId = parsePositiveIntId(req.params.id);
    if (!endingId) {
      return res.status(400).json({ success: false, message: 'Invalid ending ID.' });
    }
    const result = await Ending.unlikeEnding(endingId, req.user.id);
    if (!result) {
      return res.status(404).json({ success: false, message: 'Ending not found.' });
    }
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error('Error unliking ending:', err);
    return res.status(500).json({ success: false, message: 'Server error unliking ending.', error: err.message });
  }
};

/**
 * Submit an ending to an unfinished story
 */
const submitEnding = async (req, res) => {
  try {
    const rawStoryId = req.params.storyId || req.body.story_id;
    const { content } = req.body;
    const userId = req.user.id;

    if (!rawStoryId) {
      return res.status(400).json({
        success: false,
        message: 'Story ID is required to submit an ending.'
      });
    }

    const storyId = parsePositiveIntId(rawStoryId);
    if (!storyId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid story ID.'
      });
    }

    if (!content || !content.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Ending content is required.'
      });
    }

    // Verify story exists
    const story = await Story.findById(storyId);
    if (!story) {
      return res.status(404).json({
        success: false,
        message: `Story with ID ${storyId} not found.`
      });
    }

    // Create ending
    const ending = await Ending.create({
      content: content.trim(),
      story_id: storyId,
      user_id: userId
    });

    // Notify original story author (skips self-continuations and duplicates)
    if (ending && story.user_id && story.user_id !== userId) {
      await Notification.createContinuationNotification({
        recipientId: story.user_id,
        actorId: userId,
        endingId: ending.id,
        storyId
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Ending submitted successfully.',
      ending
    });
  } catch (err) {
    console.error('Error submitting ending:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error submitting ending.',
      error: err.message
    });
  }
};

/**
 * Retrieve all endings belonging to a story
 */
const getStoryEndings = async (req, res) => {
  try {
    const rawStoryId = req.params.storyId || req.query.story_id;

    if (!rawStoryId) {
      return res.status(400).json({
        success: false,
        message: 'Story ID is required to fetch endings.'
      });
    }

    const storyId = parsePositiveIntId(rawStoryId);
    if (!storyId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid story ID.'
      });
    }

    // Verify story exists
    const story = await Story.findById(storyId);
    if (!story) {
      return res.status(404).json({
        success: false,
        message: `Story with ID ${storyId} not found.`
      });
    }

    const viewerUserId = req.user ? req.user.id : null;
    const endings = await Ending.findByStoryId(storyId, viewerUserId);

    return res.status(200).json({
      success: true,
      story_id: Number(storyId),
      story_title: story.title,
      count: endings.length,
      endings
    });
  } catch (err) {
    console.error('Error retrieving endings:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving endings.',
      error: err.message
    });
  }
};

/**
 * Update an ending (ownership check enforced)
 */
const updateEnding = async (req, res) => {
  try {
    const endingId = parsePositiveIntId(req.params.endingId || req.params.id);
    if (!endingId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid ending ID.'
      });
    }
    const userId = req.user.id;
    const { content } = req.body;

    const ending = await Ending.findById(endingId, userId);
    if (!ending) {
      return res.status(404).json({
        success: false,
        message: `Ending with ID ${endingId} not found.`
      });
    }

    // Ownership check
    if (ending.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to edit this ending.'
      });
    }

    if (!content || !content.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Ending content cannot be empty.'
      });
    }

    const updated = await Ending.update(endingId, { content }, userId);

    return res.status(200).json({
      success: true,
      message: 'Ending updated successfully.',
      ending: updated
    });
  } catch (err) {
    console.error('Error updating ending:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error updating ending.',
      error: err.message
    });
  }
};

/**
 * Delete an ending (ownership check enforced)
 */
const deleteEnding = async (req, res) => {
  try {
    const endingId = parsePositiveIntId(req.params.endingId || req.params.id);
    if (!endingId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid ending ID.'
      });
    }
    const userId = req.user.id;

    const ending = await Ending.findById(endingId);
    if (!ending) {
      return res.status(404).json({
        success: false,
        message: `Ending with ID ${endingId} not found.`
      });
    }

    // Ownership check
    if (ending.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to delete this ending.'
      });
    }

    await Ending.delete(endingId);

    return res.status(200).json({
      success: true,
      message: 'Ending deleted successfully.'
    });
  } catch (err) {
    console.error('Error deleting ending:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error deleting ending.',
      error: err.message
    });
  }
};

const { createLikeHandlers } = require('./likeController');
const { getLikers: getEndingLikers } = createLikeHandlers('ending', 'Ending');

module.exports = {
  submitEnding,
  getStoryEndings,
  updateEnding,
  deleteEnding,
  likeEnding,
  unlikeEnding,
  getEndingLikers
};
