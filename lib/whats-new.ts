/**
 * TaskTrack release notes, newest first. Shown on /app/whats-new and in the
 * "Recently added" strip on the homepage. Only list features that are live.
 */

export interface ReleaseItem {
  title: string;
  description: string;
  /** Where in the app to try it, if there is one place. */
  href?: string;
  tag?: 'Beta';
}

export interface Release {
  /** Stable id; bump by adding a new release at the top. */
  id: string;
  date: string; // ISO date
  title: string;
  items: ReleaseItem[];
}

export const RELEASES: Release[] = [
  {
    id: '2026-12-29-voice-tutor',
    date: '2026-12-29',
    title: 'Call your tutor',
    items: [
      {
        title: 'Voice Tutor',
        description: 'Talk to an AI tutor out loud. It explains on a whiteboard, asks you questions and finds videos, and you can interrupt it whenever you like. For Premium and Max.',
        href: '/app/tutor',
        tag: 'Beta',
      },
      {
        title: 'Light mode by default',
        description: 'TaskTrack now opens in light mode. If you picked a theme before, it stays as you set it.',
        href: '/app/settings',
      },
    ],
  },
  {
    id: '2026-11-29-price-drop',
    date: '2026-11-29',
    title: 'Premium is now ₹399',
    items: [
      {
        title: 'Lower Premium price',
        description: 'Premium for 3 months went down from ₹499 to ₹399. Same features, same 500 AI credits a month.',
        href: '/app/premium',
      },
    ],
  },
  {
    id: '2026-11-25-launch',
    date: '2026-11-25',
    title: 'Free week, monthly Premium and exam boosts',
    items: [
      {
        title: 'Try Premium free for 7 days',
        description: 'One free week per account. No payment, and it switches back to Free by itself.',
        href: '/app/premium',
      },
      {
        title: 'Premium for one month',
        description: 'Just need it for exam month? Premium is now ₹149 for a month, as well as ₹499 for 3 months.',
        href: '/app/premium',
      },
      {
        title: 'Exam week boost',
        description: 'Got a test or exam in the next 7 days? Claim 20 extra AI credits for revision, once a month.',
        href: '/app',
      },
      {
        title: 'Simpler Study Session',
        description: 'Explain, Quiz and Study plan come first. Everything else is under "More ways to study".',
      },
    ],
  },
  {
    id: '2026-11-25',
    date: '2026-11-25',
    title: 'TaskTrack AI in the menu',
    items: [
      {
        title: 'Ask TaskTrack AI anything',
        description:
          'TaskTrack AI now has its own spot in the menu for general study help. For answers that know your task, open Study Session on the task.',
        href: '/app/ai',
      },
      {
        title: 'Bigger documents and new credit prices',
        description:
          'The AI now reads up to 15,000 words of each uploaded document. Free accounts get 40 credits a month; a quiz, study plan or slide deck costs 8.',
      },
    ],
  },
  {
    id: '2026-11-20',
    date: '2026-11-20',
    title: 'Whiteboard AI tutor and the new Max plan',
    items: [
      {
        title: 'AI tutor that sees your whiteboard',
        description:
          'On Premium and Max, ask about your drawing or maths working. The tutor looks at the board and can circle mistakes, add arrows and labels. Press Undo to remove its marks.',
        href: '/app/tools',
      },
      {
        title: 'Premium ₹499 and Max ₹999',
        description:
          'Premium is now ₹499 for 3 months with 500 AI credits a month. Max is ₹999 with 1,000 credits and Rewrite Coach. Credits now follow the size of each request.',
        href: '/app/premium',
      },
    ],
  },
  {
    id: '2026-11-17',
    date: '2026-11-17',
    title: 'IB Hub, daily review, streak buddies and a parent summary',
    items: [
      {
        title: 'IB grade tracker',
        description:
          'In IB Hub → Grades, add your MYP criterion marks (A–D) or DP grades (1–7). See a predicted grade for each subject and which criterion to work on next.',
        href: '/app/ib?tab=grades',
      },
      {
        title: 'Exam countdown and revision timetable',
        description:
          'Add your mock and final exam dates. TaskTrack counts down and plans revision backwards from each exam, ending with a timed past paper.',
        href: '/app/ib?tab=exams',
      },
      {
        title: 'IA and EE checkpoints',
        description:
          'Split your Extended Essay, an IA or your TOK essay into checkpoints up to the deadline. They appear in My Tasks and your calendar with the usual reminders.',
        href: '/app/ib?tab=projects',
      },
      {
        title: 'Daily 5-minute review',
        description:
          'The top of Review now picks up to 15 flashcards for today, starting with topics you got wrong in recent study-session quizzes.',
        href: '/app/review',
      },
      {
        title: 'Streak buddies',
        description:
          'Pair up with a friend from Group Study and keep a shared streak going. Your study streak now counts properly too.',
        href: '/app/group',
      },
      {
        title: 'Weekly summary for a parent (optional)',
        description:
          'Turn it on in Settings → Privacy to get a private link for a parent: tasks done, what’s due and upcoming exams. No notes, chats or grades.',
        href: '/app/settings?tab=privacy',
      },
    ],
  },
  {
    id: '2026-11-16',
    date: '2026-11-16',
    title: 'Google Classroom, better slides and monthly AI credits',
    items: [
      {
        title: 'Google Classroom import',
        description:
          'Connect your school Google account in Settings → Integrations. Assignments with due dates become tasks, sync every 10 minutes, and tick off when you turn them in. Read-only.',
        href: '/app/settings?tab=integrations',
        tag: 'Beta',
      },
      {
        title: 'Slides you can download',
        description: 'Study slide decks now come with speaker notes and download as PowerPoint, ready to open in Google Slides.',
        href: '/app/study-sessions',
      },
      {
        title: 'Monthly AI credits',
        description: 'Every account gets AI credits each month (Free 100, Premium 2,000). They refill on the 1st, and you get them back if the AI fails.',
      },
      {
        title: 'Export your tasks',
        description: 'Download all your tasks as a spreadsheet file from Settings → Data.',
        href: '/app/settings?tab=data',
      },
      {
        title: 'Faster AI',
        description: 'Study sessions, quizzes and the Grader answer noticeably quicker.',
      },
    ],
  },
  {
    id: '2026-11-13',
    date: '2026-11-13',
    title: 'Safer Group Study',
    items: [
      {
        title: 'Chat filter and reports',
        description: 'Group Study blocks swear words in messages, names and room names, and you can report a message.',
        href: '/app/group',
      },
      {
        title: 'Privacy policy and terms',
        description: 'Clear terms and privacy policy, with age consent and parent consent for Group Study.',
      },
    ],
  },
  {
    id: '2026-11-12',
    date: '2026-11-12',
    title: 'AI Grader, Group Study and New Tasks',
    items: [
      {
        title: 'AI Grader',
        description: 'Paste a draft and get an estimated IB level for each criterion, plus what to fix. Estimates are not official IB grades.',
        href: '/app/grader',
      },
      {
        title: 'Group Study',
        description: 'Private study rooms joined with a code, where the AI can help the whole group.',
        href: '/app/group',
      },
      {
        title: 'New Tasks',
        description: 'One page for tasks you have not looked at yet and what is due today.',
        href: '/app/new',
      },
      {
        title: 'Smarter sorting',
        description: 'The AI sorts imported tasks into your subjects and sets priorities from the title, so summatives come first.',
      },
    ],
  },
  {
    id: '2026-11-11',
    date: '2026-11-11',
    title: 'Day-before reminders and Google sign-in',
    items: [
      {
        title: 'Day-before reminders',
        description: 'Every task gets a reminder the day before it is due, at your default reminder time (8:00 unless you change it in Settings).',
        href: '/app/notifications',
      },
      {
        title: 'Continue with Google',
        description: 'Sign in with your Google account, and stay signed in between visits.',
      },
      {
        title: 'ManageBac every 10 minutes',
        description: 'Your ManageBac calendar now syncs every 10 minutes.',
        href: '/app/settings?tab=integrations',
      },
    ],
  },
];

export const LATEST_RELEASE_ID = RELEASES[0].id;
const SEEN_KEY = 'tasktrack.whatsnew.seen';

export function hasUnseenRelease(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) !== LATEST_RELEASE_ID;
  } catch {
    return false;
  }
}

export function markReleasesSeen(): void {
  try {
    window.localStorage.setItem(SEEN_KEY, LATEST_RELEASE_ID);
    window.dispatchEvent(new Event('tasktrack:whatsnew-seen'));
  } catch {
    // Storage blocked: the dot just keeps showing.
  }
}
