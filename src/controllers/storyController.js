const Story = require('../models/Story');
const Ending = require('../models/Ending');
const { parsePositiveIntId } = require('../utils/validation');

/**
 * Create a new unfinished story
 */
const createStory = async (req, res) => {
  try {
    const { title, content } = req.body;
    const userId = req.user.id; // from auth middleware

    if (!title || !title.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Story title is required.'
      });
    }

    if (!content || !content.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Story content is required.'
      });
    }

    const story = await Story.create({
      title: title.trim(),
      content: content.trim(),
      user_id: userId
    });

    return res.status(201).json({
      success: true,
      message: 'Unfinished story created successfully.',
      story
    });
  } catch (err) {
    console.error('Error creating story:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error creating story.',
      error: err.message
    });
  }
};

/**
 * Retrieve all stories
 */
const getAllStories = async (req, res) => {
  try {
    const stories = await Story.findAll();

    return res.status(200).json({
      success: true,
      count: stories.length,
      stories
    });
  } catch (err) {
    console.error('Error fetching stories:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving stories.',
      error: err.message
    });
  }
};

/**
 * Retrieve a single story by ID (including its endings)
 */
const getStoryById = async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid story ID.'
      });
    }

    const viewerUserId = req.user ? req.user.id : null;
    const story = await Story.findById(id, viewerUserId);
    if (!story) {
      return res.status(404).json({
        success: false,
        message: `Story with ID ${id} not found.`
      });
    }

    // Also fetch the endings for convenience
    const endings = await Ending.findByStoryId(id, viewerUserId);

    return res.status(200).json({
      success: true,
      story: {
        ...story,
        endings
      }
    });
  } catch (err) {
    console.error('Error fetching story by id:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving story.',
      error: err.message
    });
  }
};

/**
 * Update an unfinished story (ownership check enforced)
 */
const updateStory = async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid story ID.'
      });
    }
    const userId = req.user.id;
    const { title, content } = req.body;

    const story = await Story.findById(id);
    if (!story) {
      return res.status(404).json({
        success: false,
        message: `Story with ID ${id} not found.`
      });
    }

    // Ownership check
    if (story.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to edit this story.'
      });
    }

    if (title !== undefined && !title.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Title cannot be empty.'
      });
    }

    if (content !== undefined && !content.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Content cannot be empty.'
      });
    }

    const updated = await Story.update(id, { title, content });

    return res.status(200).json({
      success: true,
      message: 'Unfinished story updated successfully.',
      story: updated
    });
  } catch (err) {
    console.error('Error updating story:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error updating story.',
      error: err.message
    });
  }
};

/**
 * Delete an unfinished story (ownership check enforced)
 */
const deleteStory = async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Invalid story ID.'
      });
    }
    const userId = req.user.id;

    const story = await Story.findById(id);
    if (!story) {
      return res.status(404).json({
        success: false,
        message: `Story with ID ${id} not found.`
      });
    }

    // Ownership check
    if (story.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to delete this story.'
      });
    }

    await Story.delete(id);

    return res.status(200).json({
      success: true,
      message: 'Unfinished story deleted successfully.'
    });
  } catch (err) {
    console.error('Error deleting story:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error deleting story.',
      error: err.message
    });
  }
};

const { createLikeHandlers } = require('./likeController');
const { like: likeStory, unlike: unlikeStory, getLikers: getStoryLikers } = createLikeHandlers('story', 'Story');

module.exports = {
  createStory,
  getAllStories,
  getStoryById,
  updateStory,
  deleteStory,
  likeStory,
  unlikeStory,
  getStoryLikers
};
