# Dropped

Decided against, with the reason, so an idea can come back if the reason
stops being true.

- **Chapter-at-a-time books (Daniel, 17 Oct 2026).** Storing a book as
  chapters means search, highlights, read aloud, the reading place, sync
  and export all change, since each expects one page per clip. After
  1.29.0 a big book opens in about 3 s on a 6x-slowed CPU, so the gain
  doesn't pay for the risk. Comes back if big books feel slow on the phone.
- **A server that scrapes and stores pages.** Datacenter IPs get blocked
  by the sites people most want to save, it can't see pages behind the
  reader's login, it makes the operator the one copying and hosting the
  pages (DMCA duties), and it sees every URL everyone saves. On-device
  fetching has none of these. A stateless worker for a desktop browser
  version is still possible (on the to-do list).
- **Downloading videos.** Apple guideline 5.2.3 and Play's IP policy
  reject saving media from YouTube and similar sites. Videos are a
  thumbnail and a link.
- **React, Tailwind and shadcn/ui.** Considered from the design reference
  guide. The app is a library list, a reader and settings; a build step
  and a framework cost more than they give. The guide's principles (HIG,
  8-point grid, springs, WCAG AA) are kept in DESIGN.md.
- **Syncing saved pages through a GitHub repo, as LifeLog syncs its
  data.** Fine for a JSON index, wrong for megabytes of images, and asking
  other people for a GitHub token is a non-starter. v1 is per device with
  export and import. *Revived 2 Oct 2026:* Daniel wants it for his own
  devices; it went on the to-do list under Sync, with the image question open.
- **Exporting a clip that reads from a file (Daniel, 6 Oct 2026).** Its
  pictures stay in the original file, so an export would need them pulled
  back out; the original is already on the device and can be shared as
  it is. Export stays hidden on those clips.
- **A PDF attached to an email as its own clip (Daniel, 10 Oct 2026).**
  Not needed: an .eml opens as its text, attachments left out.
- **"Sign in with Google" in the sign-in browser.** Google refuses sign-in
  in embedded browsers; the way around is against Google's terms. Email
  and password sign-ins work.
- **An "I have 15 minutes" filter (Daniel, 17 Oct 2026).** Showing only
  clips you can finish in the time you have. Not needed.
- **"Add a feed" in the computer's sidebar (Daniel, 30 Oct 2026, 1.45.7).**
  Removed; feeds are added from the Feeds place's bar, like on a phone.
- **Drawing on a PDF itself (Daniel, 10 Nov 2026, 2.0.0).** Drawing is only
  for notes. The pen on a PDF asks to make a note from it (a copy of its
  pages), so the PDF is never marked and its own drawings aren't a second
  kind of thing to keep in step.
- **Audiobook extras (Daniel, 21 Nov 2026).** Skip silence needs a new
  player (Media3; Android's MediaPlayer can't). A dot on words the
  transcript is unsure of: the engine gives no per-word certainty.
  Hotwords: Fix this word already covers names it mishears. A
  punctuation model: Parakeet and Whisper already punctuate. Writing
  transcripts on a computer's graphics card in a desktop browser: the
  phone is where people listen.
- **A choice of how Find chapters searches (6 Dec 2026).** Asked for two
  modes, this page and its page buttons; it always does both, one after
  the other, Website sync too: there's nothing to pick. A pager whose
  buttons only a script answers is read in the Android app alone (the
  hidden browser), not guessed at on iOS or the web copy.
- **A row for a missing chapter inside the chapter list (Omri, Dec 2026).**
  Left out at first: the collection's "1 chapter didn't save" row and the
  end of the chapter before it already say so, and a row that isn't a clip
  complicates sorting, picking and long lists. Comes back if a gap is
  still missed.
