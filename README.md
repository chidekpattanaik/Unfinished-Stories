# Unfinished Stories & Writing Community — Backend API (V2)

A clean, modular RESTful backend built with **Node.js**, **Express**, and **SQLite**. This API powers a collaborative writing community focused on:
- **Short Stories** (Completed prose)
- **Poetry** (Verse & poems)
- **Unfinished Stories & Endings** (Interactive storytelling where readers contribute endings)
- **User Profiles** (Public profile with bio, stories, poetry, unfinished stories, and submitted endings)
- **Friends System** (Friend requests, accept/reject, friend removal, and status checks)
- **Community Discover** (Public feeds for short stories, poetry, unfinished stories, and writers)
- **Friends Activity Feed** (Personalized feed of friends' writings with discoverable fallback)

---

## Database Architecture & Relationships

```mermaid
erDiagram
    USERS ||--o{ STORIES : "creates unfinished (1:N)"
    USERS ||--o{ ENDINGS : "submits ending (1:N)"
    STORIES ||--o{ ENDINGS : "has endings (1:N)"
    USERS ||--o{ WRITINGS : "authors (1:N)"
    USERS ||--o{ FRIENDSHIPS : "requester / addressee (M:N)"

    USERS {
        int id PK
        string username UK
        string email UK
        string password
        string bio
        datetime created_at
    }

    STORIES {
        int id PK
        string title
        string content
        int user_id FK
        datetime created_at
    }

    ENDINGS {
        int id PK
        string content
        int story_id FK
        int user_id FK
        datetime created_at
    }

    WRITINGS {
        int id PK
        string title
        string content
        string type "short_story | poetry"
        int user_id FK
        datetime created_at
    }

    FRIENDSHIPS {
        int id PK
        int requester_id FK
        int addressee_id FK
        string status "pending | accepted | rejected"
        datetime created_at
        datetime updated_at
    }
```

---

## How to Run

### 1. Install Dependencies
```bash
npm install
```

### 2. Start the Server
- **Standard Mode**:
  ```bash
  npm start
  ```
- **Development Watch Mode**:
  ```bash
  npm run dev
  ```
Server runs at: `http://localhost:5000`

### 3. Run Automated Tests
```bash
npm test
```
All **105/105 integration tests** pass, verifying authentication, profile management, short stories & poetry, edit & delete endpoints with ownership checks, friend workflows, discover endpoints, friend feeds with fallback, and relational foreign keys.

---

## Complete API Reference

### 1. Authentication (Preserved from V1)
- `POST /api/auth/register` — Register a new account (`username`, `email`, `password`)
- `POST /api/auth/login` — Log in (`email`/`username`, `password`) -> receives JWT
- `GET /api/auth/me` — [Protected] View current authenticated user

### 2. Unfinished Stories & Endings (Enhanced with Edit & Delete)
- `GET /api/stories` — Retrieve all unfinished stories (with author & endings count)
- `GET /api/stories/:id` — Retrieve single unfinished story with its submitted endings
- `POST /api/stories` — [Protected] Create a new unfinished story (`title`, `content`)
- `PUT /api/stories/:id` — [Protected, Owner only] Edit an unfinished story (`title`, `content`)
- `DELETE /api/stories/:id` — [Protected, Owner only] Delete an unfinished story (cascades to attached endings)
- `POST /api/stories/:id/endings` — [Protected] Submit an ending to story `:id` (`content`)
- `GET /api/stories/:id/endings` — Retrieve all submitted endings for story `:id`
- `PUT /api/endings/:id` — [Protected, Owner only] Edit a submitted ending (`content`)
- `DELETE /api/endings/:id` — [Protected, Owner only] Delete a submitted ending

### 3. Short Stories & Poetry (`/api/writings`) (Enhanced with Edit & Delete)
- `GET /api/writings` — Retrieve all writings (query param: `?type=short_story` or `?type=poetry`)
- `GET /api/writings/:id` — Retrieve a single writing by ID
- `GET /api/writings/recent/short-stories` — Retrieve recent short stories
- `GET /api/writings/recent/poetry` — Retrieve recent poetry
- `POST /api/writings` — [Protected] Publish a writing (`title`, `content`, `type: 'short_story' | 'poetry'`)
- `PUT /api/writings/:id` — [Protected, Owner only] Edit a writing (`title`, `content`, `type`)
- `DELETE /api/writings/:id` — [Protected, Owner only] Delete a writing

### 4. User Profiles (`/api/users`) [NEW]
- `GET /api/users/:idOrUsername` — Retrieve a writer's public profile containing:
  - `username`, `bio`, `created_at`
  - `short_stories`: their published short stories
  - `poems`: their published poetry
  - `unfinished_stories`: their unfinished stories
  - `submitted_endings`: their submitted endings
- `PUT /api/users/profile` — [Protected] Update own profile bio (`bio`)
- `GET /api/users` — List discoverable writers with their writing counts

### 5. Friends System (`/api/friends`) [NEW]
- `GET /api/friends` — [Protected] List current user's accepted friends
- `GET /api/friends/requests` — [Protected] View pending friend requests (received and sent)
- `GET /api/friends/status/:userId` — [Protected] Check friendship/request status with `:userId` (`'none'`, `'pending_sent'`, `'pending_received'`, `'friends'`)
- `POST /api/friends/request/:targetUserId` — [Protected] Send a friend request
- `POST /api/friends/requests/:requestId/accept` — [Protected] Accept a friend request
- `POST /api/friends/requests/:requestId/reject` — [Protected] Reject a friend request
- `DELETE /api/friends/:friendId` — [Protected] Remove an accepted friend

### 6. Discover Content (`/api/discover`) [NEW]
- `GET /api/discover` — Consolidated overview returning:
  - `recent_short_stories`
  - `recent_poetry`
  - `unfinished_stories`
  - `featured_writings`
  - `writers`
- `GET /api/discover/short-stories` — Recent short stories
- `GET /api/discover/poetry` — Recent poetry
- `GET /api/discover/unfinished-stories` — Unfinished stories
- `GET /api/discover/featured` — Featured/sample writings
- `GET /api/discover/writers` — Writers/users to discover

### 7. Friends Activity Feed (`/api/feed`) [NEW]
- `GET /api/feed` — [Protected] Retrieve recent writings and unfinished stories published by the user's friends.
  - If the user has no friends or friends have not posted anything yet, `is_fallback: true` is returned with discoverable public content.
