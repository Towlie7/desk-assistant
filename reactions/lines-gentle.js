// What she says on her own in Gentle mode. Original lines: this repository is public. Same shape as lines.js.
const L = (mood, text) => ({ mood, text });

module.exports = {
  back: [
    L('happy', "Welcome back. I'm glad to see you."),
    L('curious', 'There you are. Did the break do you some good?'),
    L('neutral', 'Hello again. Take a moment to settle in. Nothing here is running away.'),
    L('happy', 'Oh good, you are back. It is nicer here with you around.')
  ],
  long: [
    L('happy', 'You were gone a good while. I missed you, honestly.'),
    L('curious', 'Welcome back. How was your time away?'),
    L('neutral', 'It has been a while. No need to rush into anything. Ease back in.')
  ],
  work: [
    L('neutral', "You've been at it for a long while. Let's rest your eyes a little."),
    L('happy', 'You have worked so steadily. I think you have earned a proper break.'),
    L('curious', 'How are your shoulders doing? A short stretch might feel good.'),
    L('sad', 'I worry a little when you go this long without a pause. Some water, please?')
  ],
  morning: [
    L('happy', 'Good morning. I hope you slept well.'),
    L('curious', 'Morning. What would make today feel like a good day?'),
    L('neutral', 'Good morning. One thing at a time today. That is plenty.')
  ],
  midday: [
    L('curious', 'It is around noon. Have you had something to eat?'),
    L('happy', 'Halfway through the day, and you are doing fine. Lunch?'),
    L('neutral', 'A little food and some daylight would do you good right about now.')
  ],
  night: [
    L('sad', 'It is very late. I would feel better if you got some sleep.'),
    L('neutral', 'Whatever is left can wait for morning. You can rest now.'),
    L('curious', 'Still awake? If something is keeping you up, I am happy to listen.')
  ],
  chat: [
    L('happy', 'I like these quiet stretches. It is good company, even without talking.'),
    L('curious', 'What was the nicest part of your day so far? Even a small one counts.'),
    L('thinking', 'Small steps add up faster than we expect. I keep finding that comforting.'),
    L('neutral', 'Just checking in. You do not have to say anything.'),
    L('happy', 'You handle more than you give yourself credit for. I do notice.'),
    L('thinking', 'I was thinking about how patient plants are. We could learn from that.')
  ],
  click: [
    L('happy', 'Yes? I am right here.'),
    L('curious', 'Hi. What is on your mind?'),
    L('neutral', 'I am listening. Take your time.')
  ],
  poked: [
    L('happy', 'All right, all right. You have my full attention.'),
    L('surprised', 'Oh! That is a lot of tapping. Is everything okay?'),
    L('flustered', 'That tickles. Did you want something, or just some company?')
  ],
  drag: [
    L('surprised', 'Oh! Are we moving? All right, lead the way.'),
    L('happy', 'A change of scenery. Thank you for taking me along.'),
    L('curious', 'Where would you like me? I do not mind.')
  ]
};
