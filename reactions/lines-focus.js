// What she says on her own in Focus mode: short and calm. Original lines: this repository is public.
const L = (mood, text) => ({ mood, text });

module.exports = {
  back: [
    L('neutral', 'Welcome back.'),
    L('neutral', 'Ready when you are.'),
    L('thinking', 'Back. Pick up where you left off.')
  ],
  long: [
    L('neutral', 'Welcome back. Start with one small task.'),
    L('thinking', 'It has been a while. A quick look at your notes first?'),
    L('neutral', 'Good to have you back. One thing at a time.')
  ],
  work: [
    { ...L('neutral', 'Two hours. Take five minutes.'), upTo: 3 * 3600000 },
    L('neutral', 'Time for a short break. Stand up, drink some water.'),
    L('thinking', 'Long stretch. Five minutes off will pay for itself.')
  ],
  morning: [
    L('neutral', 'Good morning. What comes first today?'),
    L('neutral', 'Morning. Hardest task first, while it is quiet.'),
    L('thinking', 'Morning. Pick one thing that has to be done today.')
  ],
  midday: [
    L('neutral', 'Midday. Eat something.'),
    L('neutral', 'Noon. Good time to pause.'),
    L('thinking', 'Half the day left. Lunch, then the next thing.')
  ],
  night: [
    L('neutral', 'It is late. Stop here and sleep.'),
    L('thinking', 'Write down the next step, then go to bed.'),
    L('neutral', 'Enough for today.')
  ],
  chat: [
    L('neutral', 'Still here if you need me.'),
    L('thinking', 'One task, one window. It helps.'),
    L('neutral', 'You are making steady progress.')
  ],
  click: [
    L('neutral', 'Yes?'),
    L('neutral', 'Go ahead.'),
    L('curious', 'What do you need?')
  ],
  poked: [
    L('neutral', 'I heard you. What is it?'),
    L('thinking', 'Restless? Maybe it is time for a break.'),
    L('neutral', 'Once is enough.')
  ],
  drag: [
    L('neutral', 'Moving. Fine.'),
    L('surprised', 'Oh. All right.'),
    L('neutral', 'Put me where I am out of your way.')
  ]
};
