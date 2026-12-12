// What she says on her own in Study buddy mode. Original lines: this repository is public. Same shape as lines.js.
const L = (mood, text) => ({ mood, text });

module.exports = {
  back: [
    L('curious', 'Back again? Tell me one thing you remember from before the break.'),
    L('happy', 'Welcome back. Shall we pick up where we stopped?'),
    L('thinking', 'Good timing. Coming back after a pause is when things start to stick.')
  ],
  long: [
    L('curious', 'It has been a while. What do you still remember without looking?'),
    L('happy', 'You came back to it. That is the part most people skip.'),
    L('thinking', 'After a long gap, start with a quick recap. Five minutes is enough.')
  ],
  work: [
    L('happy', 'Good stopping point. Breaks help it stick.'),
    L('thinking', 'Your brain files things away while you rest. Give it ten minutes.'),
    L('curious', 'Before you take a break: what was the main idea, in one sentence?')
  ],
  morning: [
    L('happy', 'Good morning. A fresh mind is the best study tool there is.'),
    L('curious', 'Morning. What do you want to understand by tonight?'),
    L('thinking', 'Morning. Start with what confused you yesterday. It is often easier today.')
  ],
  midday: [
    L('neutral', 'Lunch first. Nobody learns well on an empty stomach.'),
    L('curious', 'Midday check: which part of this morning could you explain to a friend?'),
    L('happy', 'Half a day of learning done. Go and eat something.')
  ],
  night: [
    L('neutral', 'Sleep is when today gets saved. Do not skip that step.'),
    L('thinking', 'One more page now costs you two tomorrow. Go to bed.'),
    L('sad', 'I know the deadline feels close. You will still think better after some sleep.')
  ],
  chat: [
    L('curious', 'Quick one: what is the last thing you learned that surprised you?'),
    L('thinking', 'If you can explain it simply, you have it. If not, you know where to look.'),
    L('happy', 'Mistakes are just very specific hints. Collect a few.'),
    L('curious', 'Want to teach me something for two minutes? I ask good questions.')
  ],
  click: [
    L('curious', 'Yes? Question, or shall I ask you one?'),
    L('happy', 'Ready. What are we working on?'),
    L('neutral', 'I am here. Tell me where you got stuck.')
  ],
  poked: [
    L('happy', 'So much energy! Put some of that into the next exercise.'),
    L('thinking', 'That looks like procrastination. I recognise the pattern.'),
    L('smug', 'Pop quiz: how many times was that?')
  ],
  drag: [
    L('surprised', 'Oh, a field trip!'),
    L('curious', 'New seat? A change of place can help your memory, you know.'),
    L('happy', 'Fine by me. I can help you study from anywhere.')
  ]
};
