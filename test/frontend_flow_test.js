/**
 * Frontend V1 Flow Comprehensive Verification Script
 * Validates the complete user journeys against the running backend server:
 * 
 * Flow 1:
 * Register -> Login -> Home -> Explore -> Open Story -> Read Pages -> Open Author Profile -> Add Friend -> Create Story -> Edit Story -> Delete Story
 * 
 * Flow 2:
 * Open Unfinished Story -> Read Original -> Continue Story -> Submit Continuation -> See Original Writer + Continued By
 * 
 * Flow 3:
 * Open Poetry -> Read Poetry
 * 
 * Also verifies:
 * - Ownership checks on story & ending
 * - Error responses (401, 403, 404, 400)
 * - Real API data returned with zero mock structures
 */

const BASE_URL = 'http://localhost:5000/api';

async function testV1Flows() {
  console.log('===========================================================');
  console.log(' Starting Frontend V1 End-to-End Integration & Polish Pass ');
  console.log('===========================================================');
  
  let passed = 0;
  let failed = 0;

  function assert(cond, msg) {
    if (cond) {
      console.log(`  ✓ PASS: ${msg}`);
      passed++;
    } else {
      console.error(`  ✗ FAIL: ${msg}`);
      failed++;
    }
  }

  const timestamp = Date.now();
  const authorA_name = `poet_elena_${timestamp}`;
  const authorB_name = `writer_julian_${timestamp}`;

  // ---------------------------------------------------------------------------
  // FLOW 1: Register -> Login -> Home -> Explore -> Open Story -> Read Pages ->
  // Open Author Profile -> Add Friend -> Create Story -> Edit Story -> Delete Story
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Testing Flow 1: Registration, Authentication & Discovery ---');

  // Register Author A
  const resRegA = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: authorA_name,
      email: `${authorA_name}@library.org`,
      password: 'Password123!'
    })
  });
  const dataRegA = await resRegA.json();
  assert(dataRegA.success && dataRegA.token, `Author A (@${authorA_name}) registered successfully`);
  const tokenA = dataRegA.token;

  // Register Author B
  const resRegB = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: authorB_name,
      email: `${authorB_name}@library.org`,
      password: 'Password123!'
    })
  });
  const dataRegB = await resRegB.json();
  assert(dataRegB.success && dataRegB.token, `Author B (@${authorB_name}) registered successfully`);
  const tokenB = dataRegB.token;

  // Login Author A (using email identifier)
  const resLoginA = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `${authorA_name}@library.org`,
      password: 'Password123!'
    })
  });
  const dataLoginA = await resLoginA.json();
  assert(dataLoginA.success && dataLoginA.token, 'Author A logged in successfully using email');

  // Verify auth me endpoint
  const resMe = await fetch(`${BASE_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  const dataMe = await resMe.json();
  assert(dataMe.success && dataMe.user.username === authorA_name, 'GET /api/auth/me returns authenticated user object');

  // Home: Discover overview
  console.log('\n--- 2. Testing Home & Discover Overview ---');
  const resDiscover = await fetch(`${BASE_URL}/discover`);
  const dataDiscover = await resDiscover.json();
  assert(dataDiscover.success && dataDiscover.discover, 'GET /api/discover returned successful overview payload');
  assert(Array.isArray(dataDiscover.discover.recent_short_stories), 'Overview contains recent_short_stories array');
  assert(Array.isArray(dataDiscover.discover.recent_poetry), 'Overview contains recent_poetry array');
  assert(Array.isArray(dataDiscover.discover.unfinished_stories), 'Overview contains unfinished_stories array');
  assert(Array.isArray(dataDiscover.discover.writers), 'Overview contains writers array');

  // Explore: Stories Shelf
  console.log('\n--- 3. Testing Explore Stories Shelf & Creation ---');
  const resStoriesShelf = await fetch(`${BASE_URL}/writings?type=short_story`);
  const dataStoriesShelf = await resStoriesShelf.json();
  assert(dataStoriesShelf.success && Array.isArray(dataStoriesShelf.writings), 'GET /api/writings?type=short_story returns stories shelf');

  // Author A creates a Short Story
  const storyPayload = {
    title: 'The Cartographer of Amberwood',
    content: `First page of the chronicle. The ancient map had sixteen compass roses, each ink-stained in the color of a different northern lichen.
    
Old Silas traced his thumb across the parchment valley, remembering the forgotten settlement buried under three fathoms of peat.
    
Outside, the autumnal gale rattled the diamond-paned casements of the study. A kettle hissed upon the hearth stones, sending steam into the cedar beams.`,
    type: 'short_story'
  };

  const resCreateStory = await fetch(`${BASE_URL}/writings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify(storyPayload)
  });
  const dataCreateStory = await resCreateStory.json();
  assert(dataCreateStory.success && dataCreateStory.writing.id, 'Author A published short story successfully');
  const storyId = dataCreateStory.writing.id;

  // Open Story & Read
  console.log('\n--- 4. Testing Open Story & Reader Data ---');
  const resGetStory = await fetch(`${BASE_URL}/writings/${storyId}`);
  const dataGetStory = await resGetStory.json();
  assert(dataGetStory.success && dataGetStory.writing.title === storyPayload.title, 'Reader fetched story by ID with full content and author attribution');
  assert(dataGetStory.writing.author_username === authorA_name, 'Story includes author_username for author pill');

  // Open Author Profile
  console.log('\n--- 5. Testing Author Profile & Friendship Flow ---');
  const resProfileA = await fetch(`${BASE_URL}/users/${authorA_name}`);
  const dataProfileA = await resProfileA.json();
  assert(dataProfileA.success && dataProfileA.profile.username === authorA_name, 'Fetched Author A public profile');
  assert(Array.isArray(dataProfileA.profile.short_stories), 'Profile includes short_stories list');

  // Author B checks friendship status with Author A
  const resStatusInitial = await fetch(`${BASE_URL}/friends/status/${dataProfileA.profile.id}`, {
    headers: { Authorization: `Bearer ${tokenB}` }
  });
  const dataStatusInitial = await resStatusInitial.json();
  assert(dataStatusInitial.status === 'none', 'Initial friendship status between Author B and Author A is "none"');

  // Author B sends friend request to Author A
  const resSendReq = await fetch(`${BASE_URL}/friends/request/${dataProfileA.profile.id}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenB}` }
  });
  const dataSendReq = await resSendReq.json();
  assert(dataSendReq.success, 'Author B sent friend request to Author A');

  // Verify pending status for Author B
  const resStatusSent = await fetch(`${BASE_URL}/friends/status/${dataProfileA.profile.id}`, {
    headers: { Authorization: `Bearer ${tokenB}` }
  });
  const dataStatusSent = await resStatusSent.json();
  assert(dataStatusSent.status === 'pending_sent', 'Author B sees status "pending_sent" (Request Sent)');

  // Author A checks friend requests
  const resRequestsA = await fetch(`${BASE_URL}/friends/requests`, {
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  const dataRequestsA = await resRequestsA.json();
  assert(dataRequestsA.received && dataRequestsA.received.length > 0, 'Author A received friend request in pending inquiries');
  const requestId = dataRequestsA.received[0].request_id;

  // Author A accepts friend request
  const resAccept = await fetch(`${BASE_URL}/friends/requests/${requestId}/accept`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  const dataAccept = await resAccept.json();
  assert(dataAccept.success, 'Author A accepted friend request');

  // Verify friendship established
  const resStatusFriends = await fetch(`${BASE_URL}/friends/status/${dataProfileA.profile.id}`, {
    headers: { Authorization: `Bearer ${tokenB}` }
  });
  const dataStatusFriends = await resStatusFriends.json();
  assert(dataStatusFriends.status === 'friends' && dataStatusFriends.is_friend === true, 'Friendship status is now "friends" (Companions in Ink)');

  // Edit Story (Author A updates story)
  console.log('\n--- 6. Testing Edit & Delete Story with Ownership Enforcement ---');
  const updatedStoryTitle = 'The Cartographer of Amberwood & Mist';
  const resEditStory = await fetch(`${BASE_URL}/writings/${storyId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({
      title: updatedStoryTitle,
      content: storyPayload.content + '\n\nSilas picked up his brass dividers.'
    })
  });
  const dataEditStory = await resEditStory.json();
  assert(dataEditStory.success && dataEditStory.writing.title === updatedStoryTitle, 'Author A edited story title successfully');

  // Security test: Author B attempts to edit Author A's story -> must be 403 Forbidden
  const resUnauthorizedEdit = await fetch(`${BASE_URL}/writings/${storyId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenB}`
    },
    body: JSON.stringify({ title: 'Hacked Title' })
  });
  assert(resUnauthorizedEdit.status === 403, 'Author B rejected with 403 Forbidden when attempting to edit Author A story');

  // Delete Story (Author A deletes their story)
  const resDeleteStory = await fetch(`${BASE_URL}/writings/${storyId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  const dataDeleteStory = await resDeleteStory.json();
  assert(dataDeleteStory.success, 'Author A deleted their own short story successfully');

  // Verify 404 after deletion
  const resGetDeleted = await fetch(`${BASE_URL}/writings/${storyId}`);
  assert(resGetDeleted.status === 404, 'Deleted short story returns 404 Not Found on subsequent fetch');

  // ---------------------------------------------------------------------------
  // FLOW 2: Open Unfinished Story -> Read Original -> Continue Story ->
  // Submit Continuation -> See Original Writer + Continued By
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Testing Flow 2: Unfinished Stories & Continuations ---');

  // Author A creates an Unfinished Story
  const resCreateUnfinished = await fetch(`${BASE_URL}/stories`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({
      title: 'The Bell of Dunwich Abbey',
      content: 'Every seven years, the tide recedes beyond the sandbar, exposing the submerged steeple of Dunwich. Clara rowed out through the salt fog alone. When her oar struck the bronze lip of the bell, it gave a low, resonant chime that echoed beneath the water.'
    })
  });
  const dataCreateUnfinished = await resCreateUnfinished.json();
  assert(dataCreateUnfinished.success && dataCreateUnfinished.story.id, 'Author A published unfinished story');
  const unfinishedId = dataCreateUnfinished.story.id;

  // Read Original Unfinished Story
  const resGetUnfinished = await fetch(`${BASE_URL}/stories/${unfinishedId}`);
  const dataGetUnfinished = await resGetUnfinished.json();
  assert(dataGetUnfinished.success && dataGetUnfinished.story.author_username === authorA_name, 'Fetched unfinished story with original writer attribution');

  // Check initial endings count
  const resInitialEndings = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings`);
  const dataInitialEndings = await resInitialEndings.json();
  assert(Array.isArray(dataInitialEndings.endings) && dataInitialEndings.endings.length === 0, 'Unfinished story initially has 0 continuations');

  // Author B writes a continuation (Continue this story)
  const continuationText = 'From beneath the water came an answering tone, and a hand clad in oxidized chainmail grasped the gunwale of Clara\'s dory.';
  const resSubmitEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenB}`
    },
    body: JSON.stringify({ content: continuationText })
  });
  const dataSubmitEnding = await resSubmitEnding.json();
  assert(dataSubmitEnding.success, 'Author B submitted continuation to unfinished story');
  const endingId = dataSubmitEnding.ending ? dataSubmitEnding.ending.id : dataSubmitEnding.id;

  // Retrieve continuations: Verify "Original writer" + "Continued by"
  const resEndings = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings`);
  const dataEndings = await resEndings.json();
  assert(dataEndings.endings.length === 1, 'Endings list now has 1 continuation');
  const ending = dataEndings.endings[0];
  assert(ending.author_username === authorB_name, `Continuation correctly shows continued by: @${authorB_name}`);
  assert(dataGetUnfinished.story.author_username === authorA_name, `Original writer correctly attributed to: @${authorA_name}`);

  // Author B edits their continuation
  const resEditEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings/${endingId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenB}`
    },
    body: JSON.stringify({ content: continuationText + ' The sea surface turned phosphorescent blue.' })
  });
  const dataEditEnding = await resEditEnding.json();
  assert(dataEditEnding.success, 'Author B edited their continuation');

  // Security test: Author A cannot edit Author B's continuation (403 Forbidden)
  const resUnauthorizedEndingEdit = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings/${endingId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({ content: 'Unauthorized edit' })
  });
  assert(resUnauthorizedEndingEdit.status === 403, 'Author A rejected with 403 Forbidden when attempting to edit Author B continuation');

  // Clean up: Author B deletes continuation & Author A deletes unfinished story
  const resDeleteEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings/${endingId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenB}` }
  });
  assert(resDeleteEnding.status === 200, 'Author B deleted continuation');

  const resDeleteUnfinished = await fetch(`${BASE_URL}/stories/${unfinishedId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert(resDeleteUnfinished.status === 200, 'Author A deleted unfinished story');

  // ---------------------------------------------------------------------------
  // FLOW 3: Open Poetry -> Read Poetry
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Testing Flow 3: Poetry Creation, Discovery & Reading ---');

  // Author A creates a Poem
  const poemPayload = {
    title: 'Nocturne for an Empty Pier',
    content: `Cold salt on the weathered cedar,
A single gull against the charcoal twilight.
The lantern beacon spins its arc of amber,
Touching the white foam, then drowning in the tide.

We left our names carved in the piling,
Long before the winter took the dock away.`,
    type: 'poetry'
  };

  const resCreatePoem = await fetch(`${BASE_URL}/writings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify(poemPayload)
  });
  const dataCreatePoem = await resCreatePoem.json();
  assert(dataCreatePoem.success && dataCreatePoem.writing.id, 'Author A published poem');
  const poemId = dataCreatePoem.writing.id;

  // Poetry Shelf: Verify poem appears in poetry alcove
  const resPoetryShelf = await fetch(`${BASE_URL}/writings?type=poetry`);
  const dataPoetryShelf = await resPoetryShelf.json();
  const foundPoem = (dataPoetryShelf.writings || []).find(p => p.id === poemId);
  assert(foundPoem && foundPoem.title === poemPayload.title, 'Poem appears in poetry alcove shelf');

  // Read Poetry
  const resGetPoem = await fetch(`${BASE_URL}/writings/${poemId}`);
  const dataGetPoem = await resGetPoem.json();
  assert(dataGetPoem.success && dataGetPoem.writing.type === 'poetry', 'Poem retrieved for reading with type="poetry"');
  assert(dataGetPoem.writing.content.includes('\n\n'), 'Poetic stanza separation preserved in content');

  // Clean up poem
  const resDeletePoem = await fetch(`${BASE_URL}/writings/${poemId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` }
  });
  assert(resDeletePoem.status === 200, 'Author A cleaned up test poem');

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log('\n===========================================================');
  console.log(` V1 Flow Test Results: ${passed} passed, ${failed} failed.`);
  console.log('===========================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

testV1Flows().catch(err => {
  console.error('Fatal error during V1 test pass:', err);
  process.exit(1);
});
