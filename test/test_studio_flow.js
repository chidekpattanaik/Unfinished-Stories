/**
 * End-to-end test script verifying the Writing Studio flows:
 * - Create Short Story, Poetry, and Unfinished Story
 * - Edit own manuscripts
 * - Delete own manuscripts
 * - Strict 403 Forbidden when attempting to edit/delete another user's work
 * - Continuation creation, editing, deleting, and ownership checks
 */

const BASE_URL = 'http://localhost:5000/api';

async function run() {
  console.log('--- Starting Writing Studio & CRUD Verification ---');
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
  const userA_name = `author_a_${timestamp}`;
  const userB_name = `author_b_${timestamp}`;

  // 1. Register User A
  const resRegA = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: userA_name,
      email: `${userA_name}@test.com`,
      password: 'Password123!'
    })
  });
  const dataRegA = await resRegA.json();
  assert(dataRegA.success && dataRegA.token, 'User A registered with valid token');
  const tokenA = dataRegA.token;

  // 2. Register User B
  const resRegB = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: userB_name,
      email: `${userB_name}@test.com`,
      password: 'Password123!'
    })
  });
  const dataRegB = await resRegB.json();
  assert(dataRegB.success && dataRegB.token, 'User B registered with valid token');
  const tokenB = dataRegB.token;

  // 3. User A creates a Short Story
  const resStory = await fetch(`${BASE_URL}/writings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({
      title: 'The Whispering Mill',
      content: 'The wooden wheel turned slowly against the mountain stream. Every rotation hummed a forgotten melody.',
      type: 'short_story'
    })
  });
  const dataStory = await resStory.json();
  assert(dataStory.success && dataStory.writing.id, 'User A created short story successfully');
  const storyId = dataStory.writing.id;

  // 4. User A creates a Poem
  const resPoem = await fetch(`${BASE_URL}/writings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({
      title: 'October Solitude',
      content: 'Amber leaves drift past the sill,\nThe hearth fire crackles deep and still.\nNight descends without a sound,\nAs shadows gather on the ground.',
      type: 'poetry'
    })
  });
  const dataPoem = await resPoem.json();
  assert(dataPoem.success && dataPoem.writing.id, 'User A created poem successfully');
  const poemId = dataPoem.writing.id;

  // 5. User A creates an Unfinished Story
  const resUnfinished = await fetch(`${BASE_URL}/stories`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({
      title: 'The Iron Key at the Crossroads',
      content: 'At the fork between the old cedar forest and the sea cliffs, Gregory found an iron key tied with faded crimson ribbon. A carved post beside it bore three runes.'
    })
  });
  const dataUnfinished = await resUnfinished.json();
  assert(dataUnfinished.success && dataUnfinished.story.id, 'User A created unfinished story successfully');
  const unfinishedId = dataUnfinished.story.id;

  // 6. Security Check: User B tries to EDIT User A's short story (Forbidden 403)
  const resBEditStory = await fetch(`${BASE_URL}/writings/${storyId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenB}`
    },
    body: JSON.stringify({
      title: 'Hacked by User B',
      content: 'Unauthorized content'
    })
  });
  assert(resBEditStory.status === 403, 'Non-owner User B cannot edit User A short story (403 Forbidden)');

  // 7. Security Check: User B tries to DELETE User A's short story (Forbidden 403)
  const resBDeleteStory = await fetch(`${BASE_URL}/writings/${storyId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${tokenB}`
    }
  });
  assert(resBDeleteStory.status === 403, 'Non-owner User B cannot delete User A short story (403 Forbidden)');

  // 8. Security Check: User B tries to EDIT User A's unfinished story (Forbidden 403)
  const resBEditUnfinished = await fetch(`${BASE_URL}/stories/${unfinishedId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenB}`
    },
    body: JSON.stringify({
      title: 'Unauthorized Unfinished Title',
      content: 'Unauthorized content'
    })
  });
  assert(resBEditUnfinished.status === 403, 'Non-owner User B cannot edit User A unfinished story (403 Forbidden)');

  // 9. Security Check: User B tries to DELETE User A's unfinished story (Forbidden 403)
  const resBDeleteUnfinished = await fetch(`${BASE_URL}/stories/${unfinishedId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${tokenB}`
    }
  });
  assert(resBDeleteUnfinished.status === 403, 'Non-owner User B cannot delete User A unfinished story (403 Forbidden)');

  // 10. User A EDITS their own short story
  const resAEditStory = await fetch(`${BASE_URL}/writings/${storyId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({
      title: 'The Whispering Mill of Glenwood',
      content: 'The ancient wooden wheel turned slowly against the mountain stream. Every rotation hummed a forgotten melody that only the owls understood.'
    })
  });
  const dataAEditStory = await resAEditStory.json();
  assert(dataAEditStory.success && dataAEditStory.writing.title === 'The Whispering Mill of Glenwood', 'Owner User A successfully updated short story title');

  // 11. User A EDITS their own unfinished story
  const resAEditUnfinished = await fetch(`${BASE_URL}/stories/${unfinishedId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({
      title: 'The Iron Key at the Foggy Crossroads',
      content: 'At the fork between the old cedar forest and the sea cliffs, Gregory found an iron key tied with faded crimson ribbon. A carved post beside it bore three runes glowing faintly in the mist.'
    })
  });
  const dataAEditUnfinished = await resAEditUnfinished.json();
  assert(dataAEditUnfinished.success && dataAEditUnfinished.story.title === 'The Iron Key at the Foggy Crossroads', 'Owner User A successfully updated unfinished story title');

  // 12. Continuation: User B submits a continuation to User A's unfinished story
  const resEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenB}`
    },
    body: JSON.stringify({
      content: 'Gregory knelt before the first rune and turned the iron key in the mossy hollow. The stone gave way, revealing a passage leading down toward the sea.'
    })
  });
  const dataEnding = await resEnding.json();
  assert(dataEnding.success && (dataEnding.ending || dataEnding.id), 'User B submitted continuation to unfinished story');
  const endingId = (dataEnding.ending ? dataEnding.ending.id : dataEnding.id);

  // 13. Security Check: User A tries to edit User B's continuation (Forbidden 403)
  const resAEditEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings/${endingId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenA}`
    },
    body: JSON.stringify({ content: 'Unauthorized continuation edit' })
  });
  assert(resAEditEnding.status === 403, 'User A cannot edit User B continuation (403 Forbidden)');

  // 14. Security Check: User A tries to delete User B's continuation (Forbidden 403)
  const resADeleteEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings/${endingId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${tokenA}`
    }
  });
  assert(resADeleteEnding.status === 403, 'User A cannot delete User B continuation (403 Forbidden)');

  // 15. User B EDITS their own continuation
  const resBEditEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings/${endingId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenB}`
    },
    body: JSON.stringify({
      content: 'Gregory knelt before the third rune and turned the iron key in the hollow. The ground trembled as a hidden stairwell spiraled into the lantern-lit depths.'
    })
  });
  const dataBEditEnding = await resBEditEnding.json();
  assert(dataBEditEnding.success, 'Owner User B successfully updated their own continuation');

  // 16. User B DELETES their own continuation
  const resBDeleteEnding = await fetch(`${BASE_URL}/stories/${unfinishedId}/endings/${endingId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${tokenB}`
    }
  });
  assert(resBDeleteEnding.status === 200, 'Owner User B successfully deleted their continuation');

  // 17. User A DELETES their own short story
  const resADeleteStory = await fetch(`${BASE_URL}/writings/${storyId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${tokenA}`
    }
  });
  assert(resADeleteStory.status === 200, 'Owner User A successfully deleted their short story');

  // Verify it is gone
  const resCheckStory = await fetch(`${BASE_URL}/writings/${storyId}`);
  assert(resCheckStory.status === 404, 'Deleted short story returns 404 Not Found');

  // 18. User A DELETES their unfinished story
  const resADeleteUnfinished = await fetch(`${BASE_URL}/stories/${unfinishedId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${tokenA}`
    }
  });
  assert(resADeleteUnfinished.status === 200, 'Owner User A successfully deleted their unfinished story');

  // Verify it is gone
  const resCheckUnfinished = await fetch(`${BASE_URL}/stories/${unfinishedId}`);
  assert(resCheckUnfinished.status === 404, 'Deleted unfinished story returns 404 Not Found');

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch(err => {
  console.error('Fatal error during test:', err);
  process.exit(1);
});
