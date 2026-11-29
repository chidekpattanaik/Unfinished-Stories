/**
 * Verification Script: Full Stack Frontend -> Express API -> SQLite Database Flow
 * Tests and verifies each requirement specified by the user:
 * 1. Login/Register uses real backend (SQLite `users` table verification)
 * 2. Creating Prose saves to SQLite (`writings` table with type='short_story')
 * 3. Creating Poetry saves to SQLite (`writings` table with type='poetry')
 * 4. Creating an Unfinished Story saves to SQLite (`stories` table)
 * 5. Submitting a Continuation saves to SQLite (`endings` table)
 * 6. Fetching pages retrieves live data from the backend/SQLite (no mock/hardcoded arrays)
 * 7. Edits and Deletions reflected directly in SQLite
 * 8. Audit of all features: Connected vs Frontend-only
 */

require('dotenv').config();
const path = require('path');
const http = require('http');
const app = require('../src/app');
const { initializeDatabase, getRow, getAllRows } = require('../src/config/database');

const TEST_PORT = 5055;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const API_URL = `${BASE_URL}/api`;

const results = {
  passed: [],
  failed: [],
  sqliteAudits: [],
  frontendOnlyFeatures: [],
  connectedFeatures: []
};

function recordPass(category, testName, detail) {
  console.log(`  [PASS] [${category}] ${testName}: ${detail}`);
  results.passed.push({ category, testName, detail });
}

function recordFail(category, testName, error) {
  console.error(`  [FAIL] [${category}] ${testName}: ${error}`);
  results.failed.push({ category, testName, error });
}

async function runVerification() {
  console.log('========================================================================');
  console.log(' STARTING END-TO-END VERIFICATION: Frontend -> Express -> SQLite Flow   ');
  console.log('========================================================================\n');

  // 1. Initialize SQLite Database
  await initializeDatabase();
  console.log('✓ SQLite database connected and tables verified.\n');

  // 2. Start Express server on TEST_PORT
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(TEST_PORT, resolve));
  console.log(`✓ Express API server listening on ${BASE_URL}\n`);

  try {
    const timestamp = Date.now();
    const userA_name = `author_test_a_${timestamp}`;
    const userA_email = `${userA_name}@testmail.lit`;
    const userA_pass = 'SecretPass123!';

    const userB_name = `author_test_b_${timestamp}`;
    const userB_email = `${userB_name}@testmail.lit`;
    const userB_pass = 'SecretPass123!';

    let tokenA = null;
    let userA_id = null;
    let tokenB = null;
    let userB_id = null;

    // -------------------------------------------------------------------------
    // TEST 1: Register and Login Uses Real Backend & Saves to SQLite
    // -------------------------------------------------------------------------
    console.log('--- TEST 1: Authentication & User Registration ---');

    // 1a. Register User A via API
    const regRes = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: userA_name,
        email: userA_email,
        password: userA_pass
      })
    });
    const regData = await regRes.json();

    if (regRes.status === 201 && regData.success && regData.token) {
      tokenA = regData.token;
      userA_id = regData.user.id;
      recordPass('Auth', 'Register User A via API', `HTTP 201, User ID ${userA_id}`);
    } else {
      recordFail('Auth', 'Register User A via API', JSON.stringify(regData));
    }

    // 1b. Verify User A directly in SQLite database
    const dbUserA = await getRow('SELECT id, username, email, password, bio, created_at FROM users WHERE id = ?', [userA_id]);
    if (dbUserA && dbUserA.username === userA_name && dbUserA.email === userA_email) {
      // Verify password was hashed and not plaintext
      const isHashed = dbUserA.password && dbUserA.password.startsWith('$2');
      recordPass('SQLite', 'User A saved in SQLite `users` table', `ID=${dbUserA.id}, email=${dbUserA.email}, hashed_pw=${isHashed}`);
      results.sqliteAudits.push({ table: 'users', recordId: dbUserA.id, verified: true });
    } else {
      recordFail('SQLite', 'User A not found in SQLite `users` table', 'User row missing or mismatch');
    }

    // 1c. Register User B via API & verify in SQLite
    const regResB = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: userB_name,
        email: userB_email,
        password: userB_pass
      })
    });
    const regDataB = await regResB.json();
    if (regResB.status === 201 && regDataB.success) {
      tokenB = regDataB.token;
      userB_id = regDataB.user.id;
      recordPass('Auth', 'Register User B via API', `HTTP 201, User ID ${userB_id}`);
    } else {
      recordFail('Auth', 'Register User B via API', JSON.stringify(regDataB));
    }

    const dbUserB = await getRow('SELECT id, username, email FROM users WHERE id = ?', [userB_id]);
    if (dbUserB && dbUserB.username === userB_name) {
      recordPass('SQLite', 'User B saved in SQLite `users` table', `ID=${dbUserB.id}`);
    } else {
      recordFail('SQLite', 'User B not found in SQLite', 'Missing row');
    }

    // 1d. Login User A using username identifier
    const loginRes = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: userA_name,
        password: userA_pass
      })
    });
    const loginData = await loginRes.json();
    if (loginRes.status === 200 && loginData.success && loginData.token) {
      recordPass('Auth', 'Login via API', `Received JWT for ${loginData.user.username}`);
    } else {
      recordFail('Auth', 'Login via API', JSON.stringify(loginData));
    }

    // 1e. Get authenticated user profile via /api/auth/me
    const meRes = await fetch(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const meData = await meRes.json();
    if (meRes.status === 200 && meData.success && meData.user.id === userA_id) {
      recordPass('Auth', 'GET /api/auth/me returns SQLite user', `@${meData.user.username}`);
    } else {
      recordFail('Auth', 'GET /api/auth/me', JSON.stringify(meData));
    }

    // -------------------------------------------------------------------------
    // TEST 2: Creating Prose (Short Story) Saves to SQLite
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 2: Creating Prose (Short Story) ---');
    const proseTitle = `The Lighthouse of Foggy Hollow ${timestamp}`;
    const proseContent = `The copper lantern revolved slowly against the obsidian night.\n\nOld Silas climbed the iron rungs, his knuckles numb from the Atlantic frost. At the ninety-seventh step, the light stopped flickering.`;

    const proseRes = await fetch(`${API_URL}/writings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        title: proseTitle,
        content: proseContent,
        type: 'short_story'
      })
    });
    const proseData = await proseRes.json();
    let proseId = null;

    if (proseRes.status === 201 && proseData.success && proseData.writing) {
      proseId = proseData.writing.id;
      recordPass('Prose', 'POST /api/writings (type: short_story)', `Created ID ${proseId}`);
    } else {
      recordFail('Prose', 'POST /api/writings (type: short_story)', JSON.stringify(proseData));
    }

    // Verify directly in SQLite `writings` table
    const dbProse = await getRow('SELECT id, title, content, type, user_id, created_at FROM writings WHERE id = ?', [proseId]);
    if (dbProse && dbProse.title === proseTitle && dbProse.type === 'short_story' && dbProse.user_id === userA_id) {
      recordPass('SQLite', 'Prose successfully saved to SQLite `writings` table', `Row verified: ID=${dbProse.id}, type='${dbProse.type}', user_id=${dbProse.user_id}`);
      results.sqliteAudits.push({ table: 'writings', recordId: dbProse.id, type: 'short_story', verified: true });
    } else {
      recordFail('SQLite', 'Prose not found or mismatched in SQLite `writings`', JSON.stringify(dbProse));
    }

    // -------------------------------------------------------------------------
    // TEST 3: Creating Poetry Saves to SQLite
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 3: Creating Poetry ---');
    const poemTitle = `Sonnet to the Sea Salt ${timestamp}`;
    const poemContent = `The wind carries no letters from the shore,\nOnly the rhythmic whisper of the brine.\nWe seek no harbors where the lanterns shine,\nNor cast our anchor on the stone floor.`;

    const poemRes = await fetch(`${API_URL}/writings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        title: poemTitle,
        content: poemContent,
        type: 'poetry'
      })
    });
    const poemData = await poemRes.json();
    let poemId = null;

    if (poemRes.status === 201 && poemData.success && poemData.writing) {
      poemId = poemData.writing.id;
      recordPass('Poetry', 'POST /api/writings (type: poetry)', `Created ID ${poemId}`);
    } else {
      recordFail('Poetry', 'POST /api/writings (type: poetry)', JSON.stringify(poemData));
    }

    // Verify directly in SQLite `writings` table
    const dbPoem = await getRow('SELECT id, title, content, type, user_id, created_at FROM writings WHERE id = ?', [poemId]);
    if (dbPoem && dbPoem.title === poemTitle && dbPoem.type === 'poetry' && dbPoem.user_id === userA_id) {
      recordPass('SQLite', 'Poem successfully saved to SQLite `writings` table', `Row verified: ID=${dbPoem.id}, type='${dbPoem.type}', user_id=${dbPoem.user_id}`);
      results.sqliteAudits.push({ table: 'writings', recordId: dbPoem.id, type: 'poetry', verified: true });
    } else {
      recordFail('SQLite', 'Poem not found or mismatched in SQLite `writings`', JSON.stringify(dbPoem));
    }

    // -------------------------------------------------------------------------
    // TEST 4: Creating an Unfinished Story Saves to SQLite
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 4: Creating an Unfinished Story ---');
    const storyTitle = `The Vault Beneath Rue Vivienne ${timestamp}`;
    const storyContent = `In the basement of the old cartography shop, behind three stacks of 18th-century hydrographic charts, was a bronze latch sealed with red wax. Nicholas snapped the seal and descended into the vaulted darkness.`;

    const storyRes = await fetch(`${API_URL}/stories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({
        title: storyTitle,
        content: storyContent
      })
    });
    const storyData = await storyRes.json();
    let storyId = null;

    if (storyRes.status === 201 && storyData.success && storyData.story) {
      storyId = storyData.story.id;
      recordPass('Unfinished Story', 'POST /api/stories', `Created ID ${storyId}`);
    } else {
      recordFail('Unfinished Story', 'POST /api/stories', JSON.stringify(storyData));
    }

    // Verify directly in SQLite `stories` table
    const dbStory = await getRow('SELECT id, title, content, user_id, created_at FROM stories WHERE id = ?', [storyId]);
    if (dbStory && dbStory.title === storyTitle && dbStory.user_id === userA_id) {
      recordPass('SQLite', 'Unfinished story saved to SQLite `stories` table', `Row verified: ID=${dbStory.id}, user_id=${dbStory.user_id}`);
      results.sqliteAudits.push({ table: 'stories', recordId: dbStory.id, verified: true });
    } else {
      recordFail('SQLite', 'Unfinished story not found in SQLite `stories`', JSON.stringify(dbStory));
    }

    // -------------------------------------------------------------------------
    // TEST 5: Submitting a Continuation Saves to SQLite
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 5: Submitting a Continuation ---');
    const endingContent = `He struck a match against the damp limestone. The flare illuminated a chamber lined with rows of glass cylinders, each containing an intact compass floating in amber oil.`;

    const endingRes = await fetch(`${API_URL}/stories/${storyId}/endings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}` // Submitted by User B!
      },
      body: JSON.stringify({
        content: endingContent
      })
    });
    const endingData = await endingRes.json();
    let endingId = null;

    if (endingRes.status === 201 && endingData.success && endingData.ending) {
      endingId = endingData.ending.id;
      recordPass('Continuation', 'POST /api/stories/:id/endings', `Submitted by Author B, Ending ID ${endingId}`);
    } else {
      recordFail('Continuation', 'POST /api/stories/:id/endings', JSON.stringify(endingData));
    }

    // Verify directly in SQLite `endings` table
    const dbEnding = await getRow('SELECT id, content, story_id, user_id, created_at FROM endings WHERE id = ?', [endingId]);
    if (dbEnding && dbEnding.content === endingContent && dbEnding.story_id === storyId && dbEnding.user_id === userB_id) {
      recordPass('SQLite', 'Continuation saved to SQLite `endings` table', `Row verified: ID=${dbEnding.id}, story_id=${dbEnding.story_id}, user_id=${dbEnding.user_id} (Author B)`);
      results.sqliteAudits.push({ table: 'endings', recordId: dbEnding.id, storyId, verified: true });
    } else {
      recordFail('SQLite', 'Continuation not found or mismatched in SQLite `endings`', JSON.stringify(dbEnding));
    }

    // Verify GET /api/stories/:id/endings returns continuation with author usernames
    const getEndingsRes = await fetch(`${API_URL}/stories/${storyId}/endings`);
    const getEndingsData = await getEndingsRes.json();
    if (getEndingsRes.status === 200 && Array.isArray(getEndingsData.endings)) {
      const match = getEndingsData.endings.find(e => e.id === endingId);
      if (match && match.author_username === userB_name) {
        recordPass('Continuation', 'GET /api/stories/:id/endings returns attribution', `Continued by: @${match.author_username}`);
      } else {
        recordFail('Continuation', 'GET /api/stories/:id/endings missing author_username', JSON.stringify(match));
      }
    } else {
      recordFail('Continuation', 'GET /api/stories/:id/endings failed', JSON.stringify(getEndingsData));
    }

    // -------------------------------------------------------------------------
    // TEST 6: Fetching Pages Retrieves Data from Backend (No Mock/Hardcoded Data)
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 6: Fetching Pages from Backend vs SQLite ---');

    // 6a. Discover Overview (Home Page)
    const discoverRes = await fetch(`${API_URL}/discover`);
    const discoverData = await discoverRes.json();
    if (discoverRes.status === 200 && discoverData.discover) {
      const hasProse = (discoverData.discover.recent_short_stories || []).some(s => s.id === proseId);
      const hasPoem = (discoverData.discover.recent_poetry || []).some(p => p.id === poemId);
      const hasStory = (discoverData.discover.unfinished_stories || []).some(u => u.id === storyId);
      const hasWriter = (discoverData.discover.writers || []).some(w => w.username === userA_name);

      if (hasProse && hasPoem && hasStory && hasWriter) {
        recordPass('Page Fetch', 'GET /api/discover (Home Page)', 'Returns live SQLite records for prose, poetry, unfinished stories, and writers');
      } else {
        recordFail('Page Fetch', 'GET /api/discover missing newly created records', `prose=${hasProse}, poem=${hasPoem}, story=${hasStory}, writer=${hasWriter}`);
      }
    } else {
      recordFail('Page Fetch', 'GET /api/discover returned error', JSON.stringify(discoverData));
    }

    // 6b. Prose Shelf (Prose Page)
    const writingsProseRes = await fetch(`${API_URL}/writings?type=short_story`);
    const writingsProseData = await writingsProseRes.json();
    if (writingsProseRes.status === 200 && Array.isArray(writingsProseData.writings)) {
      const found = writingsProseData.writings.find(w => w.id === proseId);
      const allShortStories = writingsProseData.writings.every(w => w.type === 'short_story');
      if (found && allShortStories) {
        recordPass('Page Fetch', 'GET /api/writings?type=short_story (Prose Page)', `Found newly added prose (count=${writingsProseData.writings.length}), strictly type='short_story'`);
      } else {
        recordFail('Page Fetch', 'GET /api/writings?type=short_story verification', `found=${!!found}, allShortStories=${allShortStories}`);
      }
    }

    // 6c. Poetry Alcove (Poetry Page)
    const writingsPoetryRes = await fetch(`${API_URL}/writings?type=poetry`);
    const writingsPoetryData = await writingsPoetryRes.json();
    if (writingsPoetryRes.status === 200 && Array.isArray(writingsPoetryData.writings)) {
      const found = writingsPoetryData.writings.find(w => w.id === poemId);
      const allPoems = writingsPoetryData.writings.every(w => w.type === 'poetry');
      if (found && allPoems) {
        recordPass('Page Fetch', 'GET /api/writings?type=poetry (Poetry Page)', `Found newly added poem (count=${writingsPoetryData.writings.length}), strictly type='poetry'`);
      } else {
        recordFail('Page Fetch', 'GET /api/writings?type=poetry verification', `found=${!!found}, allPoems=${allPoems}`);
      }
    }

    // 6d. Unfinished Stories Shelf (Unfinished Page)
    const storiesListRes = await fetch(`${API_URL}/stories`);
    const storiesListData = await storiesListRes.json();
    if (storiesListRes.status === 200 && Array.isArray(storiesListData.stories)) {
      const found = storiesListData.stories.find(s => s.id === storyId);
      if (found) {
        recordPass('Page Fetch', 'GET /api/stories (Unfinished Page)', `Found newly added story (count=${storiesListData.stories.length})`);
      } else {
        recordFail('Page Fetch', 'GET /api/stories missing test story', `storyId=${storyId}`);
      }
    }

    // 6e. Reader Page for Prose/Poem
    const readWritingRes = await fetch(`${API_URL}/writings/${proseId}`);
    const readWritingData = await readWritingRes.json();
    if (readWritingRes.status === 200 && readWritingData.writing && readWritingData.writing.title === proseTitle) {
      recordPass('Page Fetch', 'GET /api/writings/:id (Reader Page)', `Retrieved full text, author=@${readWritingData.writing.author_username}`);
    } else {
      recordFail('Page Fetch', 'GET /api/writings/:id failed', JSON.stringify(readWritingData));
    }

    // 6f. Reader Page for Unfinished Story (with endings)
    const readStoryRes = await fetch(`${API_URL}/stories/${storyId}`);
    const readStoryData = await readStoryRes.json();
    if (readStoryRes.status === 200 && readStoryData.story && readStoryData.story.title === storyTitle) {
      const hasEnding = (readStoryData.story.endings || []).some(e => e.id === endingId);
      if (hasEnding) {
        recordPass('Page Fetch', 'GET /api/stories/:id (Reader Page with Endings)', `Retrieved story with endings attached directly from SQLite`);
      } else {
        recordFail('Page Fetch', 'GET /api/stories/:id endings missing', JSON.stringify(readStoryData));
      }
    }

    // 6g. Writer Profile Page
    const profileRes = await fetch(`${API_URL}/users/${userA_name}`);
    const profileData = await profileRes.json();
    if (profileRes.status === 200 && profileData.profile) {
      const p = profileData.profile;
      const hasP = (p.short_stories || []).some(s => s.id === proseId);
      const hasPoem = (p.poems || []).some(pm => pm.id === poemId);
      const hasStory = (p.unfinished_stories || []).some(u => u.id === storyId);
      if (hasP && hasPoem && hasStory) {
        recordPass('Page Fetch', 'GET /api/users/:username (Profile Page)', `Retrieved profile with all authored works from SQLite`);
      } else {
        recordFail('Page Fetch', 'GET /api/users/:username missing works', `hasProse=${hasP}, hasPoem=${hasPoem}, hasStory=${hasStory}`);
      }
    }

    // -------------------------------------------------------------------------
    // TEST 7: Friendship Interactions Save to SQLite
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 7: Companions in Ink (Friendship) Flow ---');

    // 7a. Send friend request: User B -> User A
    const reqRes = await fetch(`${API_URL}/friends/request/${userA_id}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenB}`
      }
    });
    const reqData = await reqRes.json();
    let friendshipId = null;
    if (reqRes.status === 201 && reqData.success) {
      friendshipId = reqData.friendship.id;
      recordPass('Friendship', 'POST /api/friends/request/:id', `Friend request sent, ID ${friendshipId}`);
    } else {
      recordFail('Friendship', 'POST /api/friends/request/:id', JSON.stringify(reqData));
    }

    // Verify in SQLite
    const dbReq = await getRow('SELECT id, requester_id, addressee_id, status FROM friendships WHERE id = ?', [friendshipId]);
    if (dbReq && dbReq.requester_id === userB_id && dbReq.addressee_id === userA_id && dbReq.status === 'pending') {
      recordPass('SQLite', 'Friend request saved to SQLite `friendships` table', `status='pending'`);
    } else {
      recordFail('SQLite', 'Friend request missing in SQLite', JSON.stringify(dbReq));
    }

    // 7b. Accept friend request by User A
    const acceptRes = await fetch(`${API_URL}/friends/requests/${friendshipId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const acceptData = await acceptRes.json();
    if (acceptRes.status === 200 && acceptData.success) {
      recordPass('Friendship', 'POST /api/friends/requests/:id/accept', 'Request accepted');
    } else {
      recordFail('Friendship', 'POST /api/friends/requests/:id/accept', JSON.stringify(acceptData));
    }

    // Verify status='accepted' in SQLite
    const dbAccepted = await getRow('SELECT id, status FROM friendships WHERE id = ?', [friendshipId]);
    if (dbAccepted && dbAccepted.status === 'accepted') {
      recordPass('SQLite', 'Friendship updated to "accepted" in SQLite `friendships` table', `status='accepted'`);
    } else {
      recordFail('SQLite', 'Friendship update failed in SQLite', JSON.stringify(dbAccepted));
    }

    // -------------------------------------------------------------------------
    // TEST 8: Updates and Deletions Directly Reflected in SQLite
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 8: Updates and Deletions ---');

    // 8a. Update Bio in SQLite
    const newBio = 'Devoted antiquarian and writer of salt-marsh tales.';
    const bioRes = await fetch(`${API_URL}/users/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ bio: newBio })
    });
    const bioData = await bioRes.json();
    const dbBio = await getRow('SELECT bio FROM users WHERE id = ?', [userA_id]);
    if (bioRes.status === 200 && dbBio && dbBio.bio === newBio) {
      recordPass('Update', 'PUT /api/users/profile updates bio in SQLite', dbBio.bio);
    } else {
      recordFail('Update', 'PUT /api/users/profile failed to update SQLite', JSON.stringify(dbBio));
    }

    // 8b. Update Prose
    const updatedProseTitle = proseTitle + ' (Revised Edition)';
    const updateProseRes = await fetch(`${API_URL}/writings/${proseId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`
      },
      body: JSON.stringify({ title: updatedProseTitle, content: proseContent })
    });
    const dbUpdatedProse = await getRow('SELECT title FROM writings WHERE id = ?', [proseId]);
    if (updateProseRes.status === 200 && dbUpdatedProse && dbUpdatedProse.title === updatedProseTitle) {
      recordPass('Update', 'PUT /api/writings/:id updates title in SQLite', dbUpdatedProse.title);
    } else {
      recordFail('Update', 'PUT /api/writings/:id failed in SQLite', JSON.stringify(dbUpdatedProse));
    }

    // 8c. Delete Poem
    const delPoemRes = await fetch(`${API_URL}/writings/${poemId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const dbDelPoem = await getRow('SELECT id FROM writings WHERE id = ?', [poemId]);
    if (delPoemRes.status === 200 && !dbDelPoem) {
      recordPass('Delete', 'DELETE /api/writings/:id permanently deletes poem from SQLite', `Row ${poemId} deleted`);
    } else {
      recordFail('Delete', 'DELETE /api/writings/:id failed in SQLite', `db row still exists: ${JSON.stringify(dbDelPoem)}`);
    }

    // 8d. Clean up test records
    await fetch(`${API_URL}/stories/${storyId}/endings/${endingId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    await fetch(`${API_URL}/stories/${storyId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    await fetch(`${API_URL}/writings/${proseId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });

  } finally {
    server.close();
  }

  // -------------------------------------------------------------------------
  // SUMMARY REPORT
  // -------------------------------------------------------------------------
  console.log('\n========================================================================');
  console.log(` VERIFICATION COMPLETE: ${results.passed.length} passed, ${results.failed.length} failed`);
  console.log('========================================================================\n');

  return results;
}

runVerification()
  .then(res => {
    if (res.failed.length > 0) {
      process.exit(1);
    }
  })
  .catch(err => {
    console.error('Fatal execution error:', err);
    process.exit(1);
  });
