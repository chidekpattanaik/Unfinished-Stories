const express = require('express');
const cors = require('cors');
const path = require('path');
const { getRow, isPostgres } = require('./config/database');

const authRoutes = require('./routes/authRoutes');
const storyRoutes = require('./routes/storyRoutes');
const endingRoutes = require('./routes/endingRoutes');
const writingRoutes = require('./routes/writingRoutes');
const userRoutes = require('./routes/userRoutes');
const friendRoutes = require('./routes/friendRoutes');
const discoverRoutes = require('./routes/discoverRoutes');
const feedRoutes = require('./routes/feedRoutes');
const shareRoutes = require('./routes/shareRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const likeRoutes = require('./routes/likeRoutes');

const app = express();

// Trust single reverse-proxy hop (e.g. Render) so req.protocol reflects HTTPS accurately
app.set('trust proxy', 1);

// Global Middlewares
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static frontend files
app.use(express.static(path.join(__dirname, '../public')));

// Root Endpoint (serves index.html for browsers or JSON for API clients)
app.get('/', (req, res, next) => {
  if (req.accepts('html')) {
    return res.sendFile(path.join(__dirname, '../public/index.html'));
  }
  res.json({
    message: 'Welcome to the Short Stories, Poetry & Unfinished Stories API',
    version: '2.0.0',
    documentation: {
      auth: {
        register: 'POST /api/auth/register',
        login: 'POST /api/auth/login',
        me: 'GET /api/auth/me (Bearer Token)'
      },
      stories: {
        getAll: 'GET /api/stories',
        getById: 'GET /api/stories/:id',
        create: 'POST /api/stories (Bearer Token)',
        update: 'PUT /api/stories/:id (Bearer Token, Owner only)',
        delete: 'DELETE /api/stories/:id (Bearer Token, Owner only)'
      },
      endings: {
        submit: 'POST /api/stories/:id/endings (Bearer Token)',
        getByStory: 'GET /api/stories/:id/endings',
        update: 'PUT /api/endings/:id (Bearer Token, Owner only)',
        delete: 'DELETE /api/endings/:id (Bearer Token, Owner only)'
      },
      writings: {
        getAll: 'GET /api/writings?type=short_story|poetry',
        getById: 'GET /api/writings/:id',
        create: 'POST /api/writings (Bearer Token)',
        update: 'PUT /api/writings/:id (Bearer Token, Owner only)',
        delete: 'DELETE /api/writings/:id (Bearer Token, Owner only)'
      },
      users: {
        getProfile: 'GET /api/users/:idOrUsername',
        updateProfile: 'PUT /api/users/profile (Bearer Token)'
      },
      friends: {
        list: 'GET /api/friends (Bearer Token)',
        requests: 'GET /api/friends/requests (Bearer Token)',
        status: 'GET /api/friends/status/:userId (Bearer Token)',
        sendRequest: 'POST /api/friends/request/:targetUserId (Bearer Token)',
        acceptRequest: 'POST /api/friends/requests/:requestId/accept (Bearer Token)',
        rejectRequest: 'POST /api/friends/requests/:requestId/reject (Bearer Token)',
        removeFriend: 'DELETE /api/friends/:friendId (Bearer Token)'
      },
      discover: {
        overview: 'GET /api/discover',
        shortStories: 'GET /api/discover/short-stories',
        poetry: 'GET /api/discover/poetry',
        unfinishedStories: 'GET /api/discover/unfinished-stories',
        featured: 'GET /api/discover/featured',
        writers: 'GET /api/discover/writers'
      },
      feed: {
        getFriendsFeed: 'GET /api/feed (Bearer Token)'
      }
    }
  });
});

app.get('/api/health', async (req, res) => {
  try {
    await getRow('SELECT 1 AS ok');
    res.status(200).json({
      status: 'ok',
      database: isPostgres ? 'postgres' : 'sqlite',
      uptime: process.uptime()
    });
  } catch (err) {
    res.status(503).json({
      status: 'error',
      database: isPostgres ? 'postgres' : 'sqlite',
      message: 'Database connectivity check failed.'
    });
  }
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/stories', storyRoutes);
app.use('/api/endings', endingRoutes);
app.use('/api/writings', writingRoutes);
app.use('/api/users', userRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/discover', discoverRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/likes', likeRoutes);
app.use('/share', shareRoutes);

// 404 Handler for undefined routes
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Cannot ${req.method} ${req.originalUrl} - Route not found.`
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({
    success: false,
    message: 'An unexpected internal server error occurred.',
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

module.exports = app;
