/**
 * API Client Module: Interacts with the backend REST endpoints
 */

const API_BASE = '/api';

function getAuthHeader() {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseJsonSafe(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function requestJson(url, options = {}, { allowNotFound = false } = {}) {
  const res = await fetch(url, options);
  const data = await parseJsonSafe(res);

  if (allowNotFound && res.status === 404) {
    return null;
  }

  if (!res.ok) {
    const err = new Error((data && data.message) || `Request failed with status ${res.status}`);
    err.status = res.status;
    err.isServerError = res.status >= 500;
    err.data = data;
    throw err;
  }

  if (!data || typeof data !== 'object') {
    const err = new Error('Received malformed response from server.');
    err.status = res.status;
    err.isServerError = true;
    throw err;
  }

  return data;
}

async function mutateJson(url, options = {}) {
  const res = await fetch(url, options);
  const data = await parseJsonSafe(res);

  if (!data || typeof data !== 'object') {
    return {
      success: false,
      status: res.status,
      message: `Server error (${res.status}). Please try again.`
    };
  }

  return {
    ...data,
    status: res.status,
    success: typeof data.success === 'boolean' ? data.success : res.ok
  };
}

export const API = {
  // Discover Overview (Short stories, poetry, unfinished stories, writers)
  async getDiscover() {
    const data = await requestJson(`${API_BASE}/discover`);
    return data.discover || {};
  },

  // Full Writers Directory (all registered writers)
  async getAllWriters() {
    const data = await requestJson(`${API_BASE}/discover/writers?all=true`);
    return {
      writers: data.writers || [],
      total_count: Number(data.total_count ?? data.count ?? (data.writers || []).length)
    };
  },

  // Writings (Short stories and poetry)
  async getWritings(type = null) {
    const url = type ? `${API_BASE}/writings?type=${encodeURIComponent(type)}` : `${API_BASE}/writings`;
    const data = await requestJson(url);
    return data.writings || [];
  },

  async getWritingById(id) {
    const data = await requestJson(
      `${API_BASE}/writings/${encodeURIComponent(id)}`,
      { cache: 'no-store', headers: { ...getAuthHeader() } },
      { allowNotFound: true }
    );
    return data ? (data.writing || null) : null;
  },

  async createWriting(title, content, type, extra = {}) {
    return mutateJson(`${API_BASE}/writings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify({ title, content, type, ...extra })
    });
  },

  async updateWriting(id, title, content, type, extra = {}) {
    return mutateJson(`${API_BASE}/writings/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify({ title, content, type, ...extra })
    });
  },

  async deleteWriting(id) {
    return mutateJson(`${API_BASE}/writings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  // Unfinished Stories & Endings
  async getStories() {
    const data = await requestJson(`${API_BASE}/stories`);
    return data.stories || [];
  },

  async getStoryById(id) {
    const data = await requestJson(
      `${API_BASE}/stories/${encodeURIComponent(id)}`,
      { cache: 'no-store', headers: { ...getAuthHeader() } },
      { allowNotFound: true }
    );
    return data ? (data.story || null) : null;
  },

  async createStory(title, content) {
    return mutateJson(`${API_BASE}/stories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify({ title, content })
    });
  },

  async updateStory(id, title, content) {
    return mutateJson(`${API_BASE}/stories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify({ title, content })
    });
  },

  async deleteStory(id) {
    return mutateJson(`${API_BASE}/stories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async submitEnding(storyId, content) {
    return mutateJson(`${API_BASE}/stories/${encodeURIComponent(storyId)}/endings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify({ content })
    });
  },

  async getStoryEndings(storyId) {
    const data = await requestJson(`${API_BASE}/stories/${encodeURIComponent(storyId)}/endings`, {
      cache: 'no-store',
      headers: { ...getAuthHeader() }
    });
    return data.endings || [];
  },

  async updateEnding(storyId, endingId, content) {
    return mutateJson(`${API_BASE}/stories/${encodeURIComponent(storyId)}/endings/${encodeURIComponent(endingId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify({ content })
    });
  },

  async deleteEnding(storyId, endingId) {
    return mutateJson(`${API_BASE}/stories/${encodeURIComponent(storyId)}/endings/${encodeURIComponent(endingId)}`, {
      method: 'DELETE',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async likeContent(contentType, id) {
    const routeMap = { writing: 'writings', story: 'stories', ending: 'endings' };
    const resource = routeMap[contentType];
    if (!resource) throw new Error(`Unsupported content type: ${contentType}`);
    return mutateJson(`${API_BASE}/${resource}/${encodeURIComponent(id)}/like`, {
      method: 'POST',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async unlikeContent(contentType, id) {
    const routeMap = { writing: 'writings', story: 'stories', ending: 'endings' };
    const resource = routeMap[contentType];
    if (!resource) throw new Error(`Unsupported content type: ${contentType}`);
    return mutateJson(`${API_BASE}/${resource}/${encodeURIComponent(id)}/like`, {
      method: 'DELETE',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async likeEnding(endingId) {
    return this.likeContent('ending', endingId);
  },

  async unlikeEnding(endingId) {
    return this.unlikeContent('ending', endingId);
  },

  async getLikers(contentType, id, { limit = 50, offset = 0 } = {}) {
    const type = encodeURIComponent(contentType);
    const targetId = encodeURIComponent(id);
    return requestJson(
      `${API_BASE}/likes/${type}/${targetId}?limit=${encodeURIComponent(limit)}&offset=${encodeURIComponent(offset)}`,
      { cache: 'no-store' }
    );
  },

  // Writers & Profiles
  async getWriters(limit = 6) {
    const data = await requestJson(`${API_BASE}/discover/writers?limit=${encodeURIComponent(limit)}`);
    return data.writers || [];
  },

  async getUserProfile(idOrUsername) {
    const data = await requestJson(
      `${API_BASE}/users/${encodeURIComponent(idOrUsername)}`,
      { cache: 'no-store' },
      { allowNotFound: true }
    );
    return data ? (data.profile || null) : null;
  },

  async updateProfile(fields = {}) {
    return mutateJson(`${API_BASE}/users/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify(fields)
    });
  },

  async updateBio(bio) {
    return this.updateProfile({ bio });
  },

  async deleteAccount(confirmation) {
    return mutateJson(`${API_BASE}/users/profile`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      },
      body: JSON.stringify({ confirmation })
    });
  },

  // Friendships
  async getFriends() {
    const data = await requestJson(`${API_BASE}/friends`, {
      headers: getAuthHeader()
    });
    return data.friends || [];
  },

  async getFriendRequests() {
    return requestJson(`${API_BASE}/friends/requests`, {
      headers: getAuthHeader(),
      cache: 'no-store'
    });
  },

  async getNotifications() {
    return requestJson(`${API_BASE}/notifications`, {
      headers: getAuthHeader(),
      cache: 'no-store'
    });
  },

  async markNotificationsRead() {
    return mutateJson(`${API_BASE}/notifications/read`, {
      method: 'POST',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async markNotificationRead(id) {
    return mutateJson(`${API_BASE}/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async getFriendshipStatus(userId) {
    const token = localStorage.getItem('token');
    if (!token) return { status: 'none', is_friend: false };
    try {
      const res = await fetch(`${API_BASE}/friends/status/${encodeURIComponent(userId)}`, {
        headers: getAuthHeader()
      });
      if (res.status === 401) {
        localStorage.removeItem('token');
        return { status: 'none', is_friend: false };
      }
      const data = await parseJsonSafe(res);
      if (!res.ok || !data) {
        return { status: 'none', is_friend: false };
      }
      return data;
    } catch {
      return { status: 'none', is_friend: false };
    }
  },

  async sendFriendRequest(targetUserId) {
    return mutateJson(`${API_BASE}/friends/request/${encodeURIComponent(targetUserId)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader()
      }
    });
  },

  async acceptFriendRequest(requestId) {
    return mutateJson(`${API_BASE}/friends/requests/${encodeURIComponent(requestId)}/accept`, {
      method: 'POST',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async rejectFriendRequest(requestId) {
    return mutateJson(`${API_BASE}/friends/requests/${encodeURIComponent(requestId)}/reject`, {
      method: 'POST',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  async removeFriend(friendId) {
    return mutateJson(`${API_BASE}/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
      headers: {
        ...getAuthHeader()
      }
    });
  },

  // Authentication
  async getAuthConfig() {
    try {
      const res = await fetch(`${API_BASE}/auth/config`);
      if (!res.ok) return { googleEnabled: false, googleClientId: null };
      const data = await parseJsonSafe(res);
      return {
        googleEnabled: Boolean(data?.googleEnabled && data?.googleClientId),
        googleClientId: data?.googleClientId || null
      };
    } catch {
      return { googleEnabled: false, googleClientId: null };
    }
  },

  async login(identifier, password) {
    return mutateJson(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: identifier.includes('@') ? identifier : undefined,
        username: !identifier.includes('@') ? identifier : undefined,
        password
      })
    });
  },

  async register(username, email, password) {
    return mutateJson(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password })
    });
  },

  async googleAuth(credential) {
    return mutateJson(`${API_BASE}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential })
    });
  },

  async linkGoogleAccount(linkToken, password) {
    return mutateJson(`${API_BASE}/auth/google/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ linkToken, password })
    });
  },

  async getMe() {
    const token = localStorage.getItem('token');
    if (!token) return null;

    try {
      const res = await fetch(`${API_BASE}/auth/me`, {
        headers: getAuthHeader(),
        cache: 'no-store'
      });
      if (res.status === 401) {
        localStorage.removeItem('token');
        return null;
      }
      if (!res.ok) return null;
      const data = await parseJsonSafe(res);
      return data && data.success ? data.user : null;
    } catch {
      return null;
    }
  }
};
