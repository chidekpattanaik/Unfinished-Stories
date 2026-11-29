const path = require('path');
const fs = require('fs');

// Ensure test environment uses a separate test database
const TEST_DB = path.resolve(__dirname, 'test.sqlite');
if (fs.existsSync(TEST_DB)) {
  fs.unlinkSync(TEST_DB);
}

process.env.DB_PATH = TEST_DB;
process.env.PORT = '5001';
process.env.JWT_SECRET = 'test_secret_key_12345';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const { initializeDatabase, db } = require('../src/config/database');

const BASE_URL = 'http://localhost:5001';

// Helper for test assertions
let passedTests = 0;
let totalTests = 0;

function assert(condition, testName) {
  totalTests++;
  if (condition) {
    console.log(`  ✓ PASS: ${testName}`);
    passedTests++;
  } else {
    console.error(`  ✗ FAIL: ${testName}`);
    throw new Error(`Test failed: ${testName}`);
  }
}

async function runTests() {
  console.log('--- Initializing Test Database & Starting Server ---');
  await initializeDatabase();

  const server = app.listen(5001);
  console.log('Test server running at ' + BASE_URL);

  try {
    // 1. Health check
    console.log('\n--- 1. Testing Health & Root Endpoints ---');
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    assert(healthRes.status === 200, 'Health endpoint returns 200 OK');

    // 2. Authentication: Registration
    console.log('\n--- 2. Testing Authentication ---');
    const regAliceRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alice',
        email: 'alice@example.com',
        password: 'password123'
      })
    });
    const regAliceData = await regAliceRes.json();
    assert(regAliceRes.status === 201, 'Alice registered successfully (201 Created)');
    assert(regAliceData.token !== undefined, 'Alice registration returned JWT token');
    assert(regAliceData.user.username === 'alice', 'Alice user object contains correct username');
    assert(!regAliceData.user.password, 'Password hash is excluded from response');
    const aliceToken = regAliceData.token;

    // Register Bob
    const regBobRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'bob',
        email: 'bob@example.com',
        password: 'secretpassword'
      })
    });
    const regBobData = await regBobRes.json();
    assert(regBobRes.status === 201, 'Bob registered successfully (201 Created)');
    const bobToken = regBobData.token;

    // Duplicate email registration should fail
    const dupRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alice2',
        email: 'alice@example.com',
        password: 'password123'
      })
    });
    assert(dupRes.status === 409, 'Duplicate email registration rejected with 409 Conflict');

    // Login with valid credentials
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'password123'
      })
    });
    const loginData = await loginRes.json();
    assert(loginRes.status === 200, 'Alice login succeeds with 200 OK');
    assert(loginData.token !== undefined, 'Login returns valid token');

    // Login with wrong password
    const badLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'wrongpassword'
      })
    });
    assert(badLoginRes.status === 401, 'Login with invalid password rejected with 401 Unauthorized');

    // Verify /api/auth/me
    const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const meData = await meRes.json();
    assert(meRes.status === 200, '/api/auth/me succeeds with valid token');
    assert(meData.user.username === 'alice', '/api/auth/me returns authenticated user');

    // 3. Stories: Create and Read
    console.log('\n--- 3. Testing Stories API ---');
    // Unauthorized story creation
    const unauthStoryRes = await fetch(`${BASE_URL}/api/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Secret Story', content: 'No token here' })
    });
    assert(unauthStoryRes.status === 401, 'Unauthorized story creation rejected with 401');

    // Alice creates Story 1
    const story1Res = await fetch(`${BASE_URL}/api/stories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'The Whispering Lighthouse',
        content: 'The old beacon blinked three times, then stayed dark. From the churning waves below, a rhythmic knocking began against the cliffside door...'
      })
    });
    const story1Data = await story1Res.json();
    assert(story1Res.status === 201, 'Story 1 created successfully by Alice (201 Created)');
    const story1Id = story1Data.story.id;

    // Alice creates Story 2
    const story2Res = await fetch(`${BASE_URL}/api/stories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'The Clockwork Forest',
        content: 'Every oak had brass gears humming inside its bark. When Marcus stepped into the grove, every mechanical leaf turned toward him in unison...'
      })
    });
    const story2Data = await story2Res.json();
    assert(story2Res.status === 201, 'Story 2 created successfully by Alice');
    const story2Id = story2Data.story.id;

    // Get all stories
    const allStoriesRes = await fetch(`${BASE_URL}/api/stories`);
    const allStoriesData = await allStoriesRes.json();
    assert(allStoriesRes.status === 200, 'Fetch all stories returns 200 OK');
    assert(allStoriesData.stories.length === 2, 'Total stories count equals 2');
    assert(allStoriesData.stories[0].author_username === 'alice', 'Story includes author_username');

    // Get Story 1 by ID
    const singleStoryRes = await fetch(`${BASE_URL}/api/stories/${story1Id}`);
    const singleStoryData = await singleStoryRes.json();
    assert(singleStoryRes.status === 200, 'Fetch story by ID returns 200 OK');
    assert(singleStoryData.story.title === 'The Whispering Lighthouse', 'Fetched story title matches');

    // 4. Endings: Submit and Retrieve
    console.log('\n--- 4. Testing Endings API ---');
    // Bob submits ending to Story 1
    const bobEndingRes = await fetch(`${BASE_URL}/api/stories/${story1Id}/endings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`
      },
      body: JSON.stringify({
        content: 'Marcus opened the iron door to discover a submarine crew stranded from the Great War, preserved in amber light.'
      })
    });
    const bobEndingData = await bobEndingRes.json();
    assert(bobEndingRes.status === 201, 'Bob submitted ending successfully to Story 1');
    assert(bobEndingData.ending.story_id === story1Id, 'Ending belongs to Story 1');

    // Alice also submits an alternate ending to Story 1
    const aliceEndingRes = await fetch(`${BASE_URL}/api/stories/${story1Id}/endings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        content: 'The knocking ceased. As the keeper opened the portal, only a silver pocket watch sat on the wet stone, ticking backward.'
      })
    });
    assert(aliceEndingRes.status === 201, 'Alice submitted alternate ending to Story 1');

    // Submit ending to non-existent story
    const nonExistentEndingRes = await fetch(`${BASE_URL}/api/stories/9999/endings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`
      },
      body: JSON.stringify({
        content: 'This should fail because story 9999 does not exist.'
      })
    });
    assert(nonExistentEndingRes.status === 404, 'Submitting ending to invalid story returns 404 Not Found');

    // Retrieve all endings for Story 1
    const story1EndingsRes = await fetch(`${BASE_URL}/api/stories/${story1Id}/endings`);
    const story1EndingsData = await story1EndingsRes.json();
    assert(story1EndingsRes.status === 200, 'Retrieve story endings returns 200 OK');
    assert(story1EndingsData.count === 2, 'Story 1 has exactly 2 submitted endings');
    assert(story1EndingsData.endings[0].author_username === 'bob', 'First ending belongs to Bob');
    assert(story1EndingsData.endings[1].author_username === 'alice', 'Second ending belongs to Alice');

    // Verify Story 2 has 0 endings
    const story2EndingsRes = await fetch(`${BASE_URL}/api/stories/${story2Id}/endings`);
    const story2EndingsData = await story2EndingsRes.json();
    assert(story2EndingsData.count === 0, 'Story 2 has 0 endings');

    // 5. Verify Database Relationships
    console.log('\n--- 5. Verifying Database Relationships ---');
    // Story list should reflect updated endings_count
    const storiesUpdatedRes = await fetch(`${BASE_URL}/api/stories`);
    const storiesUpdatedData = await storiesUpdatedRes.json();
    const foundStory1 = storiesUpdatedData.stories.find(s => s.id === story1Id);
    const foundStory2 = storiesUpdatedData.stories.find(s => s.id === story2Id);
    assert(foundStory1.endings_count === 2, 'Story 1 reflects endings_count = 2');
    assert(foundStory2.endings_count === 0, 'Story 2 reflects endings_count = 0');

    const aliceId = regAliceData.user.id;
    const bobId = regBobData.user.id;

    // 6. User Profiles & Bio
    console.log('\n--- 6. Testing User Profiles & Bio ---');
    const updateBioRes = await fetch(`${BASE_URL}/api/users/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({ bio: 'Lover of mystery tales and gothic poetry.' })
    });
    const updateBioData = await updateBioRes.json();
    assert(updateBioRes.status === 200, 'Alice updated bio successfully (200 OK)');
    assert(updateBioData.user.bio === 'Lover of mystery tales and gothic poetry.', 'Updated user object includes bio');

    // Retrieve Alice public profile by username
    const profileRes = await fetch(`${BASE_URL}/api/users/alice`);
    const profileData = await profileRes.json();
    assert(profileRes.status === 200, 'Public profile fetched by username returns 200 OK');
    assert(profileData.profile.username === 'alice', 'Profile username matches');
    assert(profileData.profile.bio === 'Lover of mystery tales and gothic poetry.', 'Profile bio matches');
    assert(profileData.profile.unfinished_stories.length === 2, 'Profile contains Alice 2 unfinished stories');
    assert(profileData.profile.submitted_endings.length === 1, 'Profile contains Alice 1 submitted ending');

    // 7. Writing Types: Short Stories & Poetry
    console.log('\n--- 7. Testing Short Stories & Poetry (Writings) ---');
    // Alice publishes a Short Story
    const shortStoryRes = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'The Last Train to Vienna',
        content: 'Steam rose from platform nine as the conductor checked his brass pocket watch.',
        type: 'short_story'
      })
    });
    const shortStoryData = await shortStoryRes.json();
    assert(shortStoryRes.status === 201, 'Short story created successfully (201 Created)');
    assert(shortStoryData.writing.type === 'short_story', 'Writing type is short_story');
    const shortStoryId = shortStoryData.writing.id;

    // Alice publishes a Poem
    const poemRes = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'Shadows in the Mist',
        content: 'Through silver fog the shadows dance,\nA fleeting breath, a quiet glance.',
        type: 'poetry'
      })
    });
    const poemData = await poemRes.json();
    assert(poemRes.status === 201, 'Poem created successfully (201 Created)');
    assert(poemData.writing.type === 'poetry', 'Writing type is poetry');
    const poemId = poemData.writing.id;

    // Reject invalid writing type
    const invalidTypeRes = await fetch(`${BASE_URL}/api/writings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'An Invalid Book',
        content: 'Some text',
        type: 'novel'
      })
    });
    assert(invalidTypeRes.status === 400, 'Invalid writing type rejected with 400 Bad Request');

    // Fetch all writings
    const allWritingsRes = await fetch(`${BASE_URL}/api/writings`);
    const allWritingsData = await allWritingsRes.json();
    assert(allWritingsRes.status === 200, 'Fetch all writings returns 200 OK');
    assert(allWritingsData.count === 2, 'Total writings count equals 2');

    // Filter writings by type
    const filterStoryRes = await fetch(`${BASE_URL}/api/writings?type=short_story`);
    const filterStoryData = await filterStoryRes.json();
    assert(filterStoryData.count === 1 && filterStoryData.writings[0].type === 'short_story', 'Filter type=short_story returns 1 item');

    const filterPoetryRes = await fetch(`${BASE_URL}/api/writings?type=poetry`);
    const filterPoetryData = await filterPoetryRes.json();
    assert(filterPoetryData.count === 1 && filterPoetryData.writings[0].type === 'poetry', 'Filter type=poetry returns 1 item');

    // Get writing by ID
    const singleWritingRes = await fetch(`${BASE_URL}/api/writings/${shortStoryId}`);
    const singleWritingData = await singleWritingRes.json();
    assert(singleWritingRes.status === 200, 'Fetch writing by ID returns 200 OK');
    assert(singleWritingData.writing.title === 'The Last Train to Vienna', 'Fetched writing title matches');

    // Confirm unfinished stories are still completely separate
    const verifyStoriesRes = await fetch(`${BASE_URL}/api/stories`);
    const verifyStoriesData = await verifyStoriesRes.json();
    assert(verifyStoriesData.count === 2, 'Unfinished stories list remains separate and unchanged (count 2)');

    // 8. Friends System
    console.log('\n--- 8. Testing Friends System ---');
    // Check initial status between Alice and Bob
    const initStatusRes = await fetch(`${BASE_URL}/api/friends/status/${bobId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const initStatusData = await initStatusRes.json();
    assert(initStatusData.status === 'none', 'Initial friendship status is none');

    // Alice cannot send friend request to herself
    const selfReqRes = await fetch(`${BASE_URL}/api/friends/request/${aliceId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    assert(selfReqRes.status === 400, 'Self friend request rejected with 400');

    // Alice sends friend request to Bob
    const sendReqRes = await fetch(`${BASE_URL}/api/friends/request/${bobId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const sendReqData = await sendReqRes.json();
    assert(sendReqRes.status === 201, 'Alice sent friend request to Bob (201 Created)');
    const requestId = sendReqData.friendship.id;

    // Check status from Alice (pending_sent)
    const aliceCheckRes = await fetch(`${BASE_URL}/api/friends/status/${bobId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const aliceCheckData = await aliceCheckRes.json();
    assert(aliceCheckData.status === 'pending_sent', 'Alice status shows pending_sent');

    // Check status from Bob (pending_received)
    const bobCheckRes = await fetch(`${BASE_URL}/api/friends/status/${aliceId}`, {
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const bobCheckData = await bobCheckRes.json();
    assert(bobCheckData.status === 'pending_received', 'Bob status shows pending_received');

    // Bob views pending requests
    const bobRequestsRes = await fetch(`${BASE_URL}/api/friends/requests`, {
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const bobRequestsData = await bobRequestsRes.json();
    assert(bobRequestsData.received_count === 1, 'Bob has 1 received friend request');
    assert(bobRequestsData.received[0].requester_username === 'alice', 'Request is from Alice');

    // Duplicate request rejected
    const dupReqRes = await fetch(`${BASE_URL}/api/friends/request/${bobId}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    assert(dupReqRes.status === 400, 'Duplicate friend request rejected with 400');

    // Bob accepts friend request
    const acceptRes = await fetch(`${BASE_URL}/api/friends/requests/${requestId}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert(acceptRes.status === 200, 'Bob accepted friend request successfully');

    // Both see each other in their friends list
    const bobFriendsRes = await fetch(`${BASE_URL}/api/friends`, {
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const bobFriendsData = await bobFriendsRes.json();
    assert(bobFriendsData.count === 1 && bobFriendsData.friends[0].username === 'alice', 'Bob friends list contains Alice');

    const aliceFriendsRes = await fetch(`${BASE_URL}/api/friends`, {
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const aliceFriendsData = await aliceFriendsRes.json();
    assert(aliceFriendsData.count === 1 && aliceFriendsData.friends[0].username === 'bob', 'Alice friends list contains Bob');

    // Check friendship status now (friends)
    const friendsStatusRes = await fetch(`${BASE_URL}/api/friends/status/${bobId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const friendsStatusData = await friendsStatusRes.json();
    assert(friendsStatusData.status === 'friends' && friendsStatusData.is_friend === true, 'Status is friends');

    // 9. Discover Endpoints
    console.log('\n--- 9. Testing Discover Endpoints ---');
    const discoverRes = await fetch(`${BASE_URL}/api/discover`);
    const discoverData = await discoverRes.json();
    assert(discoverRes.status === 200, 'GET /api/discover returns 200 OK');
    assert(discoverData.discover.recent_short_stories.length > 0, 'Discover includes recent short stories');
    assert(discoverData.discover.recent_poetry.length > 0, 'Discover includes recent poetry');
    assert(discoverData.discover.unfinished_stories.length > 0, 'Discover includes unfinished stories');
    assert(discoverData.discover.writers.length > 0, 'Discover includes writers to discover');

    // Individual discover routes
    const discStoriesRes = await fetch(`${BASE_URL}/api/discover/short-stories`);
    assert(discStoriesRes.status === 200, 'GET /api/discover/short-stories returns 200 OK');

    const discPoetryRes = await fetch(`${BASE_URL}/api/discover/poetry`);
    assert(discPoetryRes.status === 200, 'GET /api/discover/poetry returns 200 OK');

    const discUnfinishedRes = await fetch(`${BASE_URL}/api/discover/unfinished-stories`);
    assert(discUnfinishedRes.status === 200, 'GET /api/discover/unfinished-stories returns 200 OK');

    const discWritersRes = await fetch(`${BASE_URL}/api/discover/writers`);
    assert(discWritersRes.status === 200, 'GET /api/discover/writers returns 200 OK');

    // 10. Friends Activity Feed
    console.log('\n--- 10. Testing Friends Feed & Fallback ---');
    // Bob has friend Alice, who published writings and stories
    const bobFeedRes = await fetch(`${BASE_URL}/api/feed`, {
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const bobFeedData = await bobFeedRes.json();
    assert(bobFeedRes.status === 200, 'GET /api/feed returns 200 OK for Bob');
    assert(bobFeedData.has_friends === true, 'Bob has_friends is true');
    assert(bobFeedData.is_fallback === false, 'Bob receives real friend feed (is_fallback=false)');
    assert(bobFeedData.count >= 2, 'Feed includes Alice writings/stories');

    // Register Charlie (new user with no friends)
    const regCharlieRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'charlie',
        email: 'charlie@example.com',
        password: 'charliepass'
      })
    });
    const regCharlieData = await regCharlieRes.json();
    const charlieToken = regCharlieData.token;

    // Charlie calls /api/feed (no friends) -> gets fallback content
    const charlieFeedRes = await fetch(`${BASE_URL}/api/feed`, {
      headers: { Authorization: `Bearer ${charlieToken}` }
    });
    const charlieFeedData = await charlieFeedRes.json();
    assert(charlieFeedRes.status === 200, 'GET /api/feed returns 200 OK for Charlie');
    assert(charlieFeedData.has_friends === false, 'Charlie has_friends is false');
    assert(charlieFeedData.is_fallback === true, 'Charlie receives fallback discover content');
    assert(charlieFeedData.fallback !== undefined, 'Fallback object present in response');

    // 11. Remove Friend
    console.log('\n--- 11. Testing Friend Removal ---');
    const removeFriendRes = await fetch(`${BASE_URL}/api/friends/${aliceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert(removeFriendRes.status === 200, 'Bob removed Alice from friends');

    // Verify Bob has 0 friends now
    const bobEmptyFriendsRes = await fetch(`${BASE_URL}/api/friends`, {
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    const bobEmptyFriendsData = await bobEmptyFriendsRes.json();
    assert(bobEmptyFriendsData.count === 0, 'Bob friends list is now empty');

    // Verify status returns to 'none'
    const finalStatusRes = await fetch(`${BASE_URL}/api/friends/status/${bobId}`, {
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    const finalStatusData = await finalStatusRes.json();
    assert(finalStatusData.status === 'none', 'Friendship status reverted to none');

    // 12. Edit & Delete APIs with Authentication/Ownership Checks
    console.log('\n--- 12. Testing Edit & Delete with Ownership Checks ---');

    // A. Short Story Edit & Delete
    // Bob attempts to edit Alice's short story (Forbidden)
    const unauthorizedEditStoryRes = await fetch(`${BASE_URL}/api/writings/${shortStoryId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`
      },
      body: JSON.stringify({ title: 'Hacked Title' })
    });
    assert(unauthorizedEditStoryRes.status === 403, 'Non-owner cannot edit short story (403 Forbidden)');

    // Alice edits her short story (Success)
    const aliceEditStoryRes = await fetch(`${BASE_URL}/api/writings/${shortStoryId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'The Last Train to Vienna (Revised)',
        content: 'Steam rose from platform nine as the conductor checked his silver pocket watch.'
      })
    });
    const aliceEditStoryData = await aliceEditStoryRes.json();
    assert(aliceEditStoryRes.status === 200, 'Owner can edit short story (200 OK)');
    assert(aliceEditStoryData.writing.title === 'The Last Train to Vienna (Revised)', 'Short story title was updated');

    // Bob attempts to delete Alice's short story (Forbidden)
    const unauthorizedDeleteStoryRes = await fetch(`${BASE_URL}/api/writings/${shortStoryId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert(unauthorizedDeleteStoryRes.status === 403, 'Non-owner cannot delete short story (403 Forbidden)');

    // Alice deletes her short story (Success)
    const aliceDeleteStoryRes = await fetch(`${BASE_URL}/api/writings/${shortStoryId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    assert(aliceDeleteStoryRes.status === 200, 'Owner can delete short story (200 OK)');

    // Verify deleted short story is gone
    const verifyDeletedStoryRes = await fetch(`${BASE_URL}/api/writings/${shortStoryId}`);
    assert(verifyDeletedStoryRes.status === 404, 'Deleted short story returns 404 Not Found');

    // B. Poem Edit & Delete
    // Bob attempts to edit Alice's poem (Forbidden)
    const unauthorizedEditPoemRes = await fetch(`${BASE_URL}/api/writings/${poemId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`
      },
      body: JSON.stringify({ title: 'Hacked Poem' })
    });
    assert(unauthorizedEditPoemRes.status === 403, 'Non-owner cannot edit poem (403 Forbidden)');

    // Alice edits her poem (Success)
    const aliceEditPoemRes = await fetch(`${BASE_URL}/api/writings/${poemId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'Shadows in the Mist (Second Stanza)',
        content: 'Through golden fog the shadows dance,\nA fleeting breath, a timeless glance.'
      })
    });
    assert(aliceEditPoemRes.status === 200, 'Owner can edit poem (200 OK)');

    // Bob attempts to delete Alice's poem (Forbidden)
    const unauthorizedDeletePoemRes = await fetch(`${BASE_URL}/api/writings/${poemId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert(unauthorizedDeletePoemRes.status === 403, 'Non-owner cannot delete poem (403 Forbidden)');

    // Alice deletes her poem (Success)
    const aliceDeletePoemRes = await fetch(`${BASE_URL}/api/writings/${poemId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    assert(aliceDeletePoemRes.status === 200, 'Owner can delete poem (200 OK)');

    // C. Unfinished Story Edit & Delete
    // Bob attempts to edit Alice's unfinished story (Forbidden)
    const unauthorizedEditUnfinishedRes = await fetch(`${BASE_URL}/api/stories/${story2Id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`
      },
      body: JSON.stringify({ title: 'Hacked Unfinished' })
    });
    assert(unauthorizedEditUnfinishedRes.status === 403, 'Non-owner cannot edit unfinished story (403 Forbidden)');

    // Alice edits her unfinished story (Success)
    const aliceEditUnfinishedRes = await fetch(`${BASE_URL}/api/stories/${story2Id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({
        title: 'The Clockwork Forest (Expanded)',
        content: 'Every oak had brass gears humming inside its bark. When Marcus stepped deeper into the grove, the clockwork owls took flight.'
      })
    });
    const aliceEditUnfinishedData = await aliceEditUnfinishedRes.json();
    assert(aliceEditUnfinishedRes.status === 200, 'Owner can edit unfinished story (200 OK)');
    assert(aliceEditUnfinishedData.story.title === 'The Clockwork Forest (Expanded)', 'Unfinished story title updated');

    // Bob attempts to delete Alice's unfinished story (Forbidden)
    const unauthorizedDeleteUnfinishedRes = await fetch(`${BASE_URL}/api/stories/${story2Id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert(unauthorizedDeleteUnfinishedRes.status === 403, 'Non-owner cannot delete unfinished story (403 Forbidden)');

    // Alice deletes her unfinished story (Success)
    const aliceDeleteUnfinishedRes = await fetch(`${BASE_URL}/api/stories/${story2Id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    assert(aliceDeleteUnfinishedRes.status === 200, 'Owner can delete unfinished story (200 OK)');

    // Verify deleted unfinished story is gone
    const verifyDeletedUnfinishedRes = await fetch(`${BASE_URL}/api/stories/${story2Id}`);
    assert(verifyDeletedUnfinishedRes.status === 404, 'Deleted unfinished story returns 404 Not Found');

    // D. Ending Edit & Delete
    const bobEndingId = bobEndingData.ending.id;

    // Alice attempts to edit Bob's ending (Forbidden)
    const unauthorizedEditEndingRes = await fetch(`${BASE_URL}/api/endings/${bobEndingId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`
      },
      body: JSON.stringify({ content: 'Hacked Ending Content' })
    });
    assert(unauthorizedEditEndingRes.status === 403, 'Non-owner cannot edit ending (403 Forbidden)');

    // Bob edits his ending (Success)
    const bobEditEndingRes = await fetch(`${BASE_URL}/api/endings/${bobEndingId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`
      },
      body: JSON.stringify({
        content: 'Marcus opened the iron door to discover a submarine crew stranded from the Great War, awake and welcoming him aboard.'
      })
    });
    const bobEditEndingData = await bobEditEndingRes.json();
    assert(bobEditEndingRes.status === 200, 'Owner can edit ending (200 OK)');
    assert(bobEditEndingData.ending.content.includes('welcoming him aboard'), 'Ending content updated');

    // Alice attempts to delete Bob's ending (Forbidden)
    const unauthorizedDeleteEndingRes = await fetch(`${BASE_URL}/api/endings/${bobEndingId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` }
    });
    assert(unauthorizedDeleteEndingRes.status === 403, 'Non-owner cannot delete ending (403 Forbidden)');

    // Bob deletes his ending (Success)
    const bobDeleteEndingRes = await fetch(`${BASE_URL}/api/endings/${bobEndingId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${bobToken}` }
    });
    assert(bobDeleteEndingRes.status === 200, 'Owner can delete ending (200 OK)');

    // Verify ending count on Story 1 is now 1 (only Alice's alternate ending remains)
    const story1RemainingEndingsRes = await fetch(`${BASE_URL}/api/stories/${story1Id}/endings`);
    const story1RemainingEndingsData = await story1RemainingEndingsRes.json();
    assert(story1RemainingEndingsData.count === 1, 'Story 1 now has exactly 1 ending left');
    assert(story1RemainingEndingsData.endings[0].author_username === 'alice', 'Remaining ending belongs to Alice');

    console.log(`\n===============================================`);
    console.log(` All ${passedTests}/${totalTests} integration tests passed successfully!`);
    console.log(`===============================================\n`);
  } catch (error) {
    console.error('\nTest execution encountered an error:', error);
    process.exitCode = 1;
  } finally {
    server.close();
    db.close();
    if (fs.existsSync(TEST_DB)) {
      try { fs.unlinkSync(TEST_DB); } catch (e) {}
    }
  }
}

runTests();
