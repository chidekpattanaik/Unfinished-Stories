
# Unfinished Stories

### Every story deserves to be read. Some deserve to be finished.

Unfinished Stories is a literary platform built for people who love to write, read, and discover stories. From poetry and short stories to couplets and unfinished narratives, it gives writers a space to share their work and readers an opportunity to become part of the storytelling process.

Some stories are complete. Some are waiting for the right ending. And some are simply waiting to be discovered.

---

## About

Writing can be a solitary experience, but stories don't always have to remain that way.

**Unfinished Stories** brings writers and readers together through a shared love of literature. It is a space to publish original work, explore the writings of others, build literary connections, and participate in stories that leave room for imagination.

Whether you're writing a poem at midnight, sharing a short story you've been working on, or leaving an ending to someone else's unfinished narrative, there's a place for your words here.

---

## What You Can Do

### ✍️ Share Your Writing
Publish your original work and let others discover it.

- **Poetry** — Share poems, verses and pieces of poetic expression.
- **Prose & Short Stories** — Publish narratives, reflections and stories.
- **Couplets** — Share short, two-line compositions.
- **Unfinished Stories** — Publish stories that intentionally leave the ending open for readers.

### 📖 Read & Discover
Explore writings from other members of the community. Browse different literary categories, discover new authors and find pieces that resonate with you.

### 📝 Complete a Story
Unfinished stories invite readers to contribute their own endings. A story doesn't necessarily have to end where its author stops writing.

### 👤 Build Your Writer Profile
Create your literary identity, introduce yourself through a profile, showcase your published works and add your Instagram profile.

### 🤝 Connect With Writers
Discover other writers, build connections and explore the community through the platform's social features.

### 🖋️ Manage Your Works
Create, edit and manage your published writing through your personal writing space.

---

## The Four Forms of Writing

| Category | Description |
|---|---|
| Poetry | Express ideas, emotions and experiences through poetry. |
| Prose & Short Stories | Tell stories, explore ideas or share experiences through prose. |
| Couplets | Express something meaningful through two lines of writing. |
| Unfinished Stories | Leave a narrative open and invite readers to contribute an ending. |

---

## How It Works

1. **Join the community** — Create an account or sign in.
2. **Create your profile** — Introduce yourself as a writer.
3. **Share your work** — Publish poetry, prose, couplets or unfinished stories.
4. **Explore** — Read, browse and discover works from other writers.
5. **Participate** — Contribute endings to unfinished stories.
6. **Keep writing** — Edit, manage and share more of your work.

---

## A Reading Experience

Literature deserves more than a wall of text.

Unfinished Stories provides a dedicated reading experience designed to make exploring written works enjoyable, with an emphasis on readability and presentation.

Explore works, move through longer pieces and discover writing at your own pace.

---

## Screenshots

Screenshots of the platform will be added here as the project progresses.

---

## Technology

Unfinished Stories is built using:

- **Frontend:** HTML, CSS and JavaScript
- **Backend:** Node.js and Express
- **Database:** PostgreSQL
- **Database Platform:** Supabase
- **Authentication:** JWT-based authentication, with Google Sign-In integration
- **Password Security:** bcryptjs

---

## Architecture

```mermaid
flowchart TD
    A[Reader / Writer] --> B[Frontend]
    B --> C[Express API]
    C --> D[Authentication]
    C --> E[Application Logic]
    D --> F[(PostgreSQL)]
    E --> F
    F --> G[Supabase]
```

The frontend provides the interface through which readers and writers interact with the platform. The backend handles application operations, authentication and communication with the database, where accounts and published works are stored.

---

## Running Locally

### Prerequisites

- Node.js
- npm
- A configured PostgreSQL database

### 1. Clone the repository

```bash
git clone https://github.com/chidekpattanaik/Unfinished-Stories.git
cd Unfinished-Stories
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file using the provided example:

```bash
cp .env.example .env
```

On Windows Command Prompt, you can also copy it using:

```cmd
copy .env.example .env
```

Configure the required environment variables in your `.env` file, including your database connection and authentication settings.

Never commit your `.env` file or private credentials.

### 4. Start the application

```bash
node src/server.js
```

### 5. Open the website

Visit:

```text
http://localhost:5000
```

---

## Project Status

Unfinished Stories is currently in its first public version.

The platform is being developed with the goal of creating a space where writers can share their work, readers can discover literature, and unfinished stories can become collaborative experiences.

Features and improvements may continue to evolve as the project grows.

---

## The Idea

Not every story is finished by its author.

Not every poem finds its reader immediately.

And not every ending belongs to the person who began the story.

**Unfinished Stories** is built around the idea that words can bring people together, and sometimes, a story becomes something more when someone else continues it.

---

*Made for those who write, those who read, and those who believe a story doesn't always end with the last sentence.*
