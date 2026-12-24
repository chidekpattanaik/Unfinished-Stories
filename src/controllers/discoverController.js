const Writing = require('../models/Writing');
const Story = require('../models/Story');
const User = require('../models/User');
const { parsePagination } = require('../utils/validation');

/**
 * Consolidated Discover Feed
 * Returns everything a user or new visitor needs to explore the community:
 * - recent short stories
 * - recent poetry
 * - unfinished stories
 * - featured/sample writings
 * - writers to discover
 */
const getDiscoverOverview = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 6, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const currentUserId = req.user ? req.user.id : null;

    const [shortStories, poetry, couplets, unfinishedStories, featuredWritings, writers, totalWritersCount, totalWritingsCount, totalStoriesCount] = await Promise.all([
      Writing.findRecent({ type: 'short_story', limit }),
      Writing.findRecent({ type: 'poetry', limit }),
      Writing.findRecent({ type: 'couplet', limit }),
      Story.findRecent(limit),
      Writing.findFeatured(limit),
      User.getDiscoverableWriters(limit, currentUserId),
      User.countTotalWriters(),
      Writing.countTotal(),
      Story.countTotal()
    ]);

    return res.status(200).json({
      success: true,
      discover: {
        recent_short_stories: shortStories,
        recent_poetry: poetry,
        recent_couplets: couplets,
        unfinished_stories: unfinishedStories,
        featured_writings: featuredWritings,
        writers,
        total_writers_count: totalWritersCount,
        total_published_count: totalWritingsCount + totalStoriesCount
      }
    });
  } catch (err) {
    console.error('Error fetching discover overview:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving discover overview.',
      error: err.message
    });
  }
};

/**
 * Discover recent short stories
 */
const getRecentShortStories = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const shortStories = await Writing.findRecent({ type: 'short_story', limit });

    return res.status(200).json({
      success: true,
      count: shortStories.length,
      short_stories: shortStories
    });
  } catch (err) {
    console.error('Error discovering short stories:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error discovering short stories.',
      error: err.message
    });
  }
};

/**
 * Discover recent poetry
 */
const getRecentPoetry = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const poetry = await Writing.findRecent({ type: 'poetry', limit });

    return res.status(200).json({
      success: true,
      count: poetry.length,
      poetry
    });
  } catch (err) {
    console.error('Error discovering poetry:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error discovering poetry.',
      error: err.message
    });
  }
};

/**
 * Discover recent couplets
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
    console.error('Error discovering couplets:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error discovering couplets.',
      error: err.message
    });
  }
};

/**
 * Discover unfinished stories
 */
const getUnfinishedStories = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const unfinishedStories = await Story.findRecent(limit);

    return res.status(200).json({
      success: true,
      count: unfinishedStories.length,
      unfinished_stories: unfinishedStories
    });
  } catch (err) {
    console.error('Error discovering unfinished stories:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error discovering unfinished stories.',
      error: err.message
    });
  }
};

/**
 * Discover featured/sample writings
 */
const getFeaturedWritings = async (req, res) => {
  try {
    const { limit, error } = parsePagination(req.query, { defaultLimit: 6, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const featured = await Writing.findFeatured(limit);

    return res.status(200).json({
      success: true,
      count: featured.length,
      featured_writings: featured
    });
  } catch (err) {
    console.error('Error discovering featured writings:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error discovering featured writings.',
      error: err.message
    });
  }
};

/**
 * Discover writers/users
 */
const getWriters = async (req, res) => {
  try {
    const fetchAll = req.query.all === 'true' || req.query.all === '1';
    const currentUserId = req.user ? req.user.id : null;

    if (fetchAll) {
      const [writers, totalCount] = await Promise.all([
        User.getDiscoverableWriters(null, null),
        User.countTotalWriters()
      ]);

      return res.status(200).json({
        success: true,
        count: writers.length,
        total_count: totalCount,
        writers
      });
    }

    const { limit, error } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }
    const [writers, totalCount] = await Promise.all([
      User.getDiscoverableWriters(limit, currentUserId),
      User.countTotalWriters()
    ]);

    return res.status(200).json({
      success: true,
      count: writers.length,
      total_count: totalCount,
      writers
    });
  } catch (err) {
    console.error('Error discovering writers:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error discovering writers.',
      error: err.message
    });
  }
};

module.exports = {
  getDiscoverOverview,
  getRecentShortStories,
  getRecentPoetry,
  getRecentCouplets,
  getUnfinishedStories,
  getFeaturedWritings,
  getWriters
};
