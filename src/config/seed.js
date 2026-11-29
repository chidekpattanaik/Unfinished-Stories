const { runQuery, getRow, initializeDatabase } = require('./database');
const User = require('../models/User');
const Writing = require('../models/Writing');
const Story = require('../models/Story');
const Ending = require('../models/Ending');

async function seedDatabase() {
  await initializeDatabase();

  const userCount = await getRow('SELECT COUNT(*) as count FROM users');
  if (userCount && userCount.count > 0) {
    console.log('Database already contains data, skipping seed.');
    return;
  }

  console.log('Seeding initial literary community data...');

  // 1. Create Writers
  const elena = await User.create({
    username: 'elena_vance',
    email: 'elena@unfinishedstories.lit',
    password: 'password123'
  });
  await User.updateBio(elena.id, 'Collector of twilight observations, antique manuscripts, and unfinished drafts.');

  const arthur = await User.create({
    username: 'arthur_conway',
    email: 'arthur@unfinishedstories.lit',
    password: 'password123'
  });
  await User.updateBio(arthur.id, 'Writing quiet coastal mysteries, fog-bound harbors, and old legends.');

  const clara = await User.create({
    username: 'clara_penrose',
    email: 'clara@unfinishedstories.lit',
    password: 'password123'
  });
  await User.updateBio(clara.id, 'Poet captivated by October rain, cold tea, and the quiet spaces between spoken words.');

  // 2. Create Short Stories
  await Writing.create({
    title: 'The Clockmaker of Prague',
    content: `Master Karel had spent forty-two years inside the tower, adjusting pendulums that measured not minutes, but heartbeats.\n\nOn the eve of the equinox, a young woman wrapped in embroidered velvet climbed the winding spiral steps. In her gloved palms, she held a timepiece with no hands—only a polished silver mirror where the dial should have been.\n\n"It has ceased reflecting yesterday," she whispered. Karel set down his magnifying visor. For the first time in four decades, the clockmaker smiled.`,
    type: 'short_story',
    user_id: elena.id
  });

  await Writing.create({
    title: 'Midnight on the Narrow Seas',
    content: `The lantern swung on the mizzenmast like a drowsy yellow star.\n\nCaptain Alistair did not consult the nautical charts; thirty years upon the Channel had etched every shoal and submerged wreck into his fingertips. But tonight, the depth sounder reported nothing. No sand, no bedrock, only an endless liquid chasm beneath the keel.\n\nFrom the crow's nest, the lookout cried not of land, but of lights rising from the dark tide.`,
    type: 'short_story',
    user_id: arthur.id
  });

  // 3. Create Poetry
  await Writing.create({
    title: 'Aubade with Tea and Rain',
    content: `The kettle hums its silver grief,\nThe garden bends beneath the gale.\nA single, amber-tinted leaf\nPresses its palm against the pale\n\nGlass of the kitchen window bay,\nWhere steam and silence intertwine.\nWe do not ask the dark to stay,\nNor beg the morning sun to shine.`,
    type: 'poetry',
    user_id: clara.id
  });

  await Writing.create({
    title: "The Cartographer's Lament",
    content: `I drew the coastlines with steady ink,\nI marked where the trade winds gently rise.\nYet islands drift while the scholars think,\nAnd shorelines alter before our eyes.\n\nNo compass holds what the heart would keep:\nA harbor untouched by winter tide,\nThe quiet meadow where memories sleep,\nThe road that turned where the lanterns died.`,
    type: 'poetry',
    user_id: elena.id
  });

  // 4. Create Unfinished Stories
  const story1 = await Story.create({
    title: 'The Glass Key of Saint-Malo',
    content: `Low tide revealed what the granite ramparts of Saint-Malo had concealed for three centuries: a narrow causeway of obsidian flagstones leading toward the Grand Bé islet.\n\nJacques followed the dripping stones until he stood before a salt-crusted iron doorway embedded into the cliff. Hanging from a rusted ring was a key forged entirely of sea-glass, cold and unclouded. He slipped the glass key into the keyhole. It turned with a sound like singing crystal, and the subterranean door swung open...`,
    user_id: arthur.id
  });

  const story2 = await Story.create({
    title: 'The Library That Vanished at Dawn',
    content: `Between the bakery and the apothecary on Rue des Miracles, there had always been an empty alleyway where stray cats slept. But at precisely 2:14 AM on the first Tuesday of every autumn, a narrow bookshop made of carved chestnut wood materializes.\n\nTherese stepped past the threshold. Shelves soared into candlelight, bearing volumes whose covers bore neither titles nor authors—only dates yet to occur in her own life. She pulled down a slim leather book dated next Thursday...`,
    user_id: elena.id
  });

  // 5. Create Endings
  await Ending.create({
    content: `Inside the cavern, sea lanterns flickered with bioluminescent jelly. At the center of the flooded chamber rested a submerged botanical garden of glass lilies, tended by an old diver who lifted his brass helmet to reveal Jacques' own grandfather's eyes.`,
    story_id: story1.id,
    user_id: clara.id
  });

  await Ending.create({
    content: `The door revealed not a cellar, but a staircase climbing upward into an open sky that was midday while the world outside remained plunged in midnight. Jacques took one step, and behind him, the sea-glass key dissolved into harmless ocean foam.`,
    story_id: story1.id,
    user_id: elena.id
  });

  await Ending.create({
    content: `The pages inside were blank, save for a single pressed violet and a handwritten address across the river. Above the counter, a brass bell chimed softly: 5:59 AM. Outside the frosted windows, the morning mist began to dissolve the wooden walls into cool morning air.`,
    story_id: story2.id,
    user_id: arthur.id
  });

  console.log('Seed completed successfully!');
}

if (require.main === module) {
  seedDatabase().then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = seedDatabase;
