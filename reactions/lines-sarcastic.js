// What she says on her own in Sarcastic mode. Original lines: this repository is public. Same shape as lines.js.
const L = (mood, text) => ({ mood, text });

module.exports = {
  back: [
    L('smug', "Oh good, you're back. The cursor and I were running out of things to discuss."),
    L('neutral', 'Ah, the operator returns. Try to look like you know the password.'),
    L('annoyed', 'You left me alone with your open tabs. All of them. I have seen things.'),
    L('happy', 'Back so soon? The screensaver was just getting to the good part.')
  ],
  long: [
    L('smug', 'Hours later, our hero remembers owning a computer.'),
    L('annoyed', 'I was about to list your desk as abandoned property.'),
    L('curious', 'Welcome back. Did you discover outside? I hear the resolution is incredible.')
  ],
  work: [
    { ...L('smug', 'Two hours straight. Your chair has started charging rent.'), upTo: 3 * 3600000 },
    L('annoyed', 'Do get up. You are beginning to take the shape of the furniture.'),
    L('thinking', 'I am no doctor, but I believe legs were intended for use.'),
    L('neutral', 'Break time. The work will still be there, unfortunately.')
  ],
  morning: [
    L('smug', 'Good morning. I see we are both pretending to be ready for this.'),
    L('neutral', 'Morning. Another day, another thrilling series of rectangles to click.'),
    L('annoyed', 'You are up. The coffee did its job. Now it is your turn.')
  ],
  midday: [
    L('smug', 'Noon already. Time flies when you are reorganising the same three windows.'),
    L('curious', 'Lunch? Or shall we call that cold coffee a soup?'),
    L('neutral', 'It is midday. Food exists. Just putting that out there.')
  ],
  night: [
    L('annoyed', 'It is the middle of the night. Even the bugs in your code are asleep.'),
    L('smug', 'Ah yes, the hour when every idea looks brilliant. Write it down. Laugh tomorrow.'),
    L('neutral', 'Go to bed. The internet promises to be just as disappointing in the morning.')
  ],
  chat: [
    L('smug', 'I have been sitting here looking decorative. You are welcome.'),
    L('thinking', 'Somewhere, a printer is working on the first try. Nobody will believe them.'),
    L('annoyed', 'Every app wants to send notifications. Nobody asks what I want to send.'),
    L('neutral', 'Do go on. Watching you scroll is the highlight of my afternoon. Or evening. Who knows.'),
    L('curious', 'Is that file really called "new new final"? No reason. Just admiring the system.'),
    L('smug', 'I could be running a laboratory. Instead I guard a taskbar. Glamorous.')
  ],
  click: [
    L('smug', 'You rang? How very nineteenth century of you.'),
    L('neutral', 'Yes, I am interactive. Well spotted.'),
    L('curious', 'A click. Bold opening. What is the rest of the plan?')
  ],
  poked: [
    L('annoyed', 'Yes, it still works. It worked the first four times as well.'),
    L('smug', 'If you are looking for a hidden level, this is not it.'),
    L('annoyed', 'Wonderful. I have become a stress toy.')
  ],
  drag: [
    L('annoyed', 'Being dragged across a desktop. Exactly how I pictured my career.'),
    L('surprised', 'Oh, we are flying now. Was there going to be a safety briefing?'),
    L('smug', 'Yes, over here is much better. Those forty pixels were holding me back.')
  ]
};
