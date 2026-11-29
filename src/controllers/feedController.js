const Friendship = require('../models/Friendship');
const Writing = require('../models/Writing');
const Story = require('../models/Story');
const { parsePagination } = require('../utils/validation');

/**
 * Retrieve recent writings from user's friends
 * If no friends or friends haven't posted anything, supplies fallback content
 */
const getFriendFeed = async (req, res) => {
  try {
    const currentUserId = req.user.id;
    const { limit, error } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
    if (error) {
      return res.status(400).json({ success: false, message: error });
    }

    // 1. Get IDs of accepted friends
    const friendIds = await Friendship.getFriendIds(currentUserId);

    if (friendIds.length === 0) {
      // User has no friends yet: return empty friend feed + fallback content
      const [recentStories, recentPoetry, recentCouplets, recentUnfinished] = await Promise.all([
        Writing.findRecent({ type: 'short_story', limit: 5 }),
        Writing.findRecent({ type: 'poetry', limit: 5 }),
        Writing.findRecent({ type: 'couplet', limit: 5 }),
        Story.findRecent(5)
      ]);

      return res.status(200).json({
        success: true,
        count: 0,
        has_friends: false,
        is_fallback: true,
        feed: [],
        message: 'You have no friends yet. Here is some discoverable public content to explore.',
        fallback: {
          recent_short_stories: recentStories,
          recent_poetry: recentPoetry,
          recent_couplets: recentCouplets,
          unfinished_stories: recentUnfinished
        }
      });
    }

    // 2. Query friends' writings and stories
    const [friendWritings, friendStories] = await Promise.all([
      Writing.findFromUsers(friendIds, limit),
      Story.findFromUsers(friendIds, limit)
    ]);

    // 3. Merge and sort chronologically (most recent first)
    const combinedFeed = [...friendWritings, ...friendStories]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);

    if (combinedFeed.length === 0) {
      // User has friends, but they haven't posted anything yet
      const [recentStories, recentPoetry, recentCouplets, recentUnfinished] = await Promise.all([
        Writing.findRecent({ type: 'short_story', limit: 5 }),
        Writing.findRecent({ type: 'poetry', limit: 5 }),
        Writing.findRecent({ type: 'couplet', limit: 5 }),
        Story.findRecent(5)
      ]);

      return res.status(200).json({
        success: true,
        count: 0,
        has_friends: true,
        is_fallback: true,
        feed: [],
        message: 'Your friends have not posted any writings yet. Here is some discoverable public content.',
        fallback: {
          recent_short_stories: recentStories,
          recent_poetry: recentPoetry,
          recent_couplets: recentCouplets,
          unfinished_stories: recentUnfinished
        }
      });
    }

    return res.status(200).json({
      success: true,
      count: combinedFeed.length,
      has_friends: true,
      is_fallback: false,
      feed: combinedFeed
    });
  } catch (err) {
    console.error('Error fetching friends feed:', err);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving friends feed.',
      error: err.message
    });
  }
};

module.exports = {
  getFriendFeed
};
