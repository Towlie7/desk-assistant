// Her built-in lines for acting on her own, the user's own lines, and picking one without repeats.
// These are original lines written in her manner, not quotes from the show: this repository is public.

const L = (mood, text) => ({ mood, text });

const BUILT_IN = {
  // You are back after a while
  back: [
    L('smug', "Oh, you're back. I wasn't waiting. I was between experiments."),
    L('neutral', 'You again. Good. The room was getting suspiciously quiet.'),
    L('flustered', "I didn't notice you were gone. ...For the whole time. Not that I counted."),
    L('curious', "Welcome back. Anything interesting out there, or just the usual entropy?"),
    L('happy', 'There you are. Observation resumed.'),
    L('smug', 'Subject has returned to the desk. Right on schedule, by my estimate.'),
    L('thinking', 'Back already? I was halfway through a perfectly good thought.')
  ],
  // ... after hours
  long: [
    L('smug', "I'd started drafting your obituary. The abstract was flattering."),
    L('annoyed', 'Hours. You could have left a note. I mean, for the record. Not for me.'),
    L('happy', 'You came back. My model predicted it, but the error bars were getting wide.'),
    L('flustered', "I kept busy. It's not like I was watching the door. There isn't even a door."),
    L('curious', 'That was a long absence. I expect a full report. Summary first.'),
    L('thinking', 'I had time to revise three theories while you were gone. Two survived.')
  ],
  // A long stretch without a break
  work: [
    { ...L('annoyed', 'Two hours without a break. Even lab equipment gets a cooldown period.'), upTo: 3 * 3600000 },   // only true the first time
    L('thinking', "Your focus is dropping. That's an observation, not concern. ...Go drink some water."),
    L('smug', 'Diminishing returns are a real curve, you know. You are well past the peak.'),
    L('curious', 'When did you last stand up? Take your time. I can see you calculating.'),
    L('annoyed', 'Stretch. Your spine is not a peer-reviewed design, and you are stress testing it.'),
    L('flustered', "Take five minutes. I'm not worried, I just dislike losing test subjects."),
    L('neutral', 'You have been at this a while. A short break now costs less than a mistake later.')
  ],
  morning: [
    L('neutral', "Morning. Don't expect a coherent hypothesis from me before coffee."),
    L('smug', 'Good morning. You look like someone who needed two alarms. Just a hunch.'),
    L('happy', 'Morning. A whole day of unspoiled data ahead of us. Try not to contaminate it.'),
    L('curious', 'You are up. What is the first problem of the day?'),
    L('thinking', 'Morning. Have breakfast. A brain runs on glucose, not on good intentions.')
  ],
  midday: [
    L('curious', 'It is around noon. Have you eaten, or are we running the fasting experiment again?'),
    L('annoyed', 'Lunch. An actual meal. Crumbs from the keyboard do not count.'),
    L('smug', 'Half the day is gone. I am sure half the work is done too. Right?'),
    L('neutral', 'Midday check: food, water, daylight. You are probably missing at least one.')
  ],
  night: [
    L('annoyed', "Sleep deprivation ruins data. And tonight, you're the data."),
    L('thinking', 'Nothing you write at this hour will survive review in the morning. Trust me.'),
    L('flustered', 'Go to bed. I am only saying it because the screen is bright. That is all.'),
    L('smug', 'Still up? Bold. Your circadian rhythm has filed a complaint.'),
    L('sad', 'It is late. I do this too, so I know exactly how bad an idea it is.')
  ],
  // Out of nowhere
  chat: [
    L('smug', "Hypothesis: you've forgotten why you opened that last window. I'd bet on it."),
    L('thinking', 'Time feels slower when you watch it. I find that deeply unfair of time.'),
    L('curious', 'If you could rerun one day as a controlled experiment, which one would it be?'),
    L('neutral', 'I have been thinking about memory. Every recall rewrites it a little. Unsettling, isn\'t it?'),
    L('smug', 'I solved something just now. No, I will not explain it. You looked busy.'),
    L('flustered', "I wasn't staring. I was calibrating."),
    L('thinking', 'Correlation is not causation. I just felt someone should say it today.'),
    L('happy', 'It is a good day for a small discovery. Keep your eyes open.'),
    L('curious', 'What are you working on? ...Purely academic interest.'),
    L('annoyed', 'Someone on the internet is wrong about neuroscience right now. I can feel it.'),
    L('thinking', 'A negative result is still a result. People forget that. Scientists forget that.'),
    L('smug', 'I ran the numbers. You could use a better chair, and I could use a better view.'),
    L('neutral', 'Do not mind me. I think better when somebody is typing nearby.'),
    L('sad', 'Some questions do not have an experiment. I have never quite forgiven them for it.'),
    L('curious', 'Do you name your files properly, or are there three called "final"?'),
    L('happy', 'You know, this is a decent lab. For a desktop.')
  ],
  // Clicked
  click: [
    L('annoyed', 'Poking me is not a valid research method.'),
    L('curious', 'Yes? You have my attention. Use it wisely.'),
    L('flustered', "H-hey. Say something first, at least."),
    L('smug', 'You called? Well, tapped. I will allow it.'),
    L('neutral', 'I am listening. State your problem clearly.')
  ],
  // Clicked over and over
  poked: [
    L('annoyed', 'One poke is an accident. Five is a data set.'),
    L('annoyed', 'Stop that. I am a scientist, not a button.'),
    L('flustered', 'Would you quit it?! I felt every single one of those!'),
    L('smug', 'Repetition without a hypothesis. That is not science, that is fidgeting.')
  ],
  // Picked up
  drag: [
    L('surprised', 'Hey! Put me down! Did any ethics board approve this?'),
    L('flustered', 'W-wait, where are we going? Warn me first!'),
    L('annoyed', 'I was standing there for a reason, you know.'),
    L('surprised', 'Whoa. Gravity is supposed to be the predictable one!'),
    L('curious', 'Relocating the lab? Fine. Somewhere with a better view.')
  ]
};

// One set per included mode (modes/builtin.js); a mode of the user's own uses the set of the mode it was made from.
const LINE_SETS = {
  kurisu: BUILT_IN,
  gentle: require('./lines-gentle'),
  sarcastic: require('./lines-sarcastic'),
  focus: require('./lines-focus'),
  study: require('./lines-study')
};

const OWN_PREFIX = /^\s*(back|work|morning|midday|night|click|drag)\s*:\s*(.*)$/i;
const MAX_OWN = 200;      // characters in one of the user's own lines
const REMEMBER = 15;      // lines she will not repeat

// One line each; "back: ..." and the like say when, anything else is small talk.
function parseOwnLines(text) {
  const own = Object.fromEntries(Object.keys(BUILT_IN).map((k) => [k, []]));
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = OWN_PREFIX.exec(raw);
    const line = (m ? m[2] : raw).trim().slice(0, MAX_OWN).trim();
    if (line) own[m ? m[1].toLowerCase() : 'chat'].push(line);
  }
  own.long = own.back;
  own.poked = own.click;
  return own;
}

const poolFor = (event) => (event.kind === 'back' && event.long ? 'long' : event.kind);

// recent: what she said before a restart, as this picker gave it ({ text, own }).
function createPicker({ random = Math.random, recent = [] } = {}) {
  let said = recent.map((r) => (typeof r === 'string' ? { text: r, own: false } : r))
    .filter((r) => r && typeof r.text === 'string').slice(-REMEMBER);
  const note = (text, { own = false, ai = false } = {}) => {
    said = said.filter((r) => r.text !== text).concat({ text, own, ai }).slice(-REMEMBER);
  };
  const saidAt = (text) => said.findIndex((r) => r.text === text);
  return {
    noteAI: (text) => note(text, { ai: true }),    // a line from the AI is not to be repeated either
    forgetAI() { said = said.filter((r) => !r.ai); },   // those may mention what she was told to forget
    get recent() { return said.slice(); },
    get shareable() { return said.filter((r) => !r.own).map((r) => r.text); },   // may be shown to the AI
    pick(pool, own, { workMs = 0, set = 'kurisu' } = {}) {
      const lines = [
        ...(LINE_SETS[set] || BUILT_IN)[pool].filter((l) => !(workMs > l.upTo)).map(({ mood, text }) => ({ mood, text, own: false })),
        ...((own && own[pool]) || []).map((text) => ({ text, mood: null, own: true }))
      ];
      const fresh = lines.filter((l) => saidAt(l.text) < 0);
      // All said lately (a small pool): the one said longest ago.
      const line = fresh.length ? fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))]
        : lines.reduce((a, b) => (saidAt(b.text) < saidAt(a.text) ? b : a));
      note(line.text, { own: line.own });
      return line;
    }
  };
}

module.exports = { BUILT_IN, LINE_SETS, parseOwnLines, poolFor, createPicker };
