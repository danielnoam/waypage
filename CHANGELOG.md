# Changelog

All notable changes to Carry-on. Newest first.

## [1.80.0] - 2026-12-26

### Changed
- A sync setup link asks before it connects this device, and only once the app lock is open. A link someone else sent you could have put your library in their GitHub account.
- Android: the phone's Google backup keeps your library and settings but no longer your sync token, server passwords or App lock. On a new phone your clips are there, and you connect sync and your servers again. Google keeps 25 MB per app, so a bigger library still needs GitHub sync or a Google Drive backup. Android only.

### Fixed
- Hebrew: the rows in sync's history start at the right, like the rest of the screen.
- Reader settings: when the tab icons don't fit (a small phone, bigger text or display size), the row scrolls sideways instead of running past its box, and the open tab is scrolled into view.

## [1.79.0] - 2026-12-25

### Added
- While Narrate plays, double tap a sentence to read on from its start.
- Narrate can mark the sentence being read instead of its paragraph: pick Mark › Sentence in Narrate's settings. The page follows the sentence down a long paragraph, and a double tap reads from the sentence as it's marked. The phone's voices say only which few sentences they're on, so the sentence is worked out from the time, at a pace each voice learns as it reads; it can be a moment early or late.
- Search on the selection bar looks the selected words up on Google, in the browser.
- Test builds: tap a build to see its version and what to test, with a box to tick for each result. The list shows each APK's size.
- Android: an app download can be cancelled, in Test builds and in Downloads, and a notification says when it's ready to install, even if Android closed the app.

### Changed
- While Narrate is paused, a double tap on a sentence moves the reading there and it stays paused; Play reads on from that sentence. A single tap on the text now waits a moment while paused too, as it does while playing.
- The selection bar is one panel, each button an icon over its word, and it scrolls sideways when there are more than fit. It now has Copy and Share, and in the reader the phone's own Copy and Share menu no longer shows above it.
- Test builds are built again after each minor or major release, so they still install once you've updated. A pull request from before this needs main merged into it once.

### Fixed
- Tapping a second test build while one downloads says so, instead of marking it paused while the first went on unseen.
- Android: pausing an app download works at once even when nothing is coming in.
- A chapter number typed in a collection's Custom order just as the list was drawn again (a cover landing, a sync) kept the old order underneath, so an older copy of the app showed the chapters in the wrong order.
- Hold at the end of a comic: a hold begun just before you open another volume no longer skips on to the one after it, and scrolling on while the next volume loads no longer causes an error.
- Start and Continue in a collection keep round corners when the Narrate button beside them is hidden, while selecting or narrating.
- Find chapters and Website sync read the whole chapter list on more sites, such as NovelNice: lists whose pages are plain links, numbers or a drop-down, story pages that show only their newest chapters, and lists of up to 200 pages (was 40).
- A chapter list's page that doesn't load is tried again, and Waypage says when some of the list couldn't be read.
- A chapter list's Next and Order links are no longer saved as chapters, and a last page with one or two chapters is no longer missed.
- A collection made from a chapter list is named after the story, not the site, when the site gives the page its own name (NovelNice).
- The last choices in a long drop-down, like New series… in Save with options, no longer sit under Android's navigation buttons where they couldn't be tapped. The menus of clips and collections stay clear of them too.
- Narrate's light no longer cuts off the bottoms of letters (g, p, y) in the line above when the line spacing is tight.
- The reader's bar shows a clip's new name as soon as it changes elsewhere (a sync from another device, Sync history, Edit clips, or Rename in the library beside the reader), instead of only after leaving the clip. A name you're typing in the bar is never replaced.
- A story added from a collection's + with Find chapters is saved as a series inside that collection, not as loose chapters in it. The collection itself can still be picked.
- Select in a collection or a series shows what you tap again: the ticks and the count had stopped appearing.
- Selecting in a collection: the ticks no longer sit on top of the titles, seen most in Hebrew.

## [1.78.1] - 2026-12-17

### Fixed
- The library opens again after the word filter is used: it no longer stops at “Waypage couldn't open your library” (state.filter.startsWith is not a function). Picking in Show no longer wipes the word filter's list on that phone; a list it wiped comes back at the next sync.

## [1.78.0] - 2026-12-17

### Added
- A watched folder that's in Google Drive shows the Drive icon in Settings › Library.
- Sync files (off by default, Settings › GitHub sync › Files): books, PDFs and comics read from outside go up to your waypage-data repo, and your other devices list them in Files and download one when you open it, at your place. Wi-Fi only unless you change it; Delete everywhere in a file's menu removes it from every device, and for 30 days you can bring it back from Synced files. Watched folders' files too, with a switch under each folder to leave one out. Never audiobooks. Android app only for now.
- Folders in Drive (Settings › Google Drive, Android): pick a Google Drive folder and Waypage keeps a copy of every book in it on the phone, to read offline. A book added in Drive comes in, one removed there leaves. A watched folder in another cloud, like OneDrive, keeps copies too.
- With Sync files on, a file that stays on this phone shows a crossed-out cloud on its card, and one waiting to go up a cloud with an arrow, which moves while it's sent. Show has a new Only on this phone choice.
- On Android, pressing the pen's side button twice quickly while it hovers swaps the pen or highlighter to the colour used just before, and again swaps back. Android only; not built for iOS or the web copy.

### Changed
- Discover: on a site's page, its lists (Popular this week, Top rated and the rest) are one drop-down beside the genre's, on one line, instead of a row of buttons running off the screen.
- A watched folder that would lose a lot of files at once asks first, in case the folder is offline or still loading.
- The Aa sheet's tabs are icons now, each the same as its button in the reader's bar; the open tab shows its name beside its icon.
- The library's View options show each layout as a small drawing, and Continue, Series and Tags as chips to turn on and off, in place of switches.
- The ⋯ menus, the highlight colours and the Aa panel on a tablet open and close like the drop-downs, growing out of their button.
- Feeds, Newsletters and Discover: the picked chip's fill slides to the one you tap or swipe to.
- Screens and the sidebar come to rest softly instead of stopping dead at the edge.
- Show's first choice is All, not All clips. Cards under On GitHub show just the size. Download, Delete and Retry sit on the line with the size.
- Sync keeps where you are (reading, listening, files read from outside, and when you last opened Feeds) only in its small progress files, no longer also in the whole library file. The library file is smaller, and syncing a new clip, a tag or a feed no longer sends every clip's place along with it. A device that hasn't updated asks you to Update or Sync anyway the first time it syncs after this. Update every device: one on 1.71.0 or older syncs without asking and stops seeing places from your other devices.
- Segmented choices (Scroll or Pages, Margins, themes and the rest) slide to the one you pick, like a switch's knob.
- The Aa sheet's tabs slide to the one you pick: the tab opens as its name comes in, and the last one closes as its name goes.
- Drop-downs open as Android's own menus do: they grow out of their button as they fade in, and go back into it the same way.
- Panels from the bottom of the screen ease into place instead of stopping short at the top.
- Select is a button in a collection's top bar, not in its ⋯ menu.

### Fixed
- A switch in Settings that redraws its page (an extension's) slides again instead of jumping.
- A big library is quicker: going back from a clip, the sidebar and scrolling no longer stall while the collections are worked out again and again.
- A sync that brings nothing new no longer saves and redraws the whole library, which made the app stall every few minutes with a big library.
- A collection's name in the top bar sits at the start, beside Back, not against the buttons at the end.
- The library no longer spins on “Opening your library” forever when something goes wrong as Waypage opens: after a while it says so, with Try again and Report a problem, and Report a problem keeps what went wrong. Sync, feeds and new-chapter checks also wait until the library is read.
- A clip or note renamed in the reader keeps its new name. With sync on, a rename made while a sync was running came undone when it finished, and the old name was back after leaving the clip. Edits made in Edit clips during a sync are kept the same way.
- On a computer, the rows of feeds, newsletters, tags and collections scroll sideways with the mouse wheel or a drag, so the ones past the edge can be reached.
- A note zoomed in Pages with two pages side by side: both pages can be drawn on and erased again, and a page chosen in Page view is the one shown, not a later one.

### Removed
- Aa › Layout's switches for the Narrate button and the Filter tab: both are always there.
- The line under the layouts in the library's View options.

## [1.77.0] - 2026-12-12

### Added
- Android Auto: a Favourite star on the playing screen, for narrated clips and audiobooks. It shows filled for a favourite, and the app picks the change up when it opens. Starred clips show a ★ in the car's lists. Android only.
- Filter: a cut (A/N and the like) now leaves a small ⋯ in its place; tap it to read what's hidden, and again to hide it.
- Filter: words and cuts can be filtered for a whole collection (or series), from the Filter tab's "Applies to" or from a selection; clips added to it later take them too.
- A backup keeps the global filter list, and restoring it brings the list back unless it changed here since.

### Changed
- **Update every device you sync to this version.** The next release changes how sync stores where you are in each clip (it moves out of the library file into the small progress files). A device left on an older version will ask you to Update before it syncs, and one on 1.71.0 or older won't ask at all and will stop seeing your places from other devices.
- Android Auto: a collection shows each clip's number, as on its page, in the page's sort (Number, Chapter, Release date, Date added or Title, either way) and look (covers as a grid, or a list), with Last read beside Continue and Newest. The car and the lock screen's track number is now the clip's number in its collection. Android only.

### Fixed
- Android Auto: narrating a collection's clips one after another no longer stops after about eight of them with the app closed. The car now carries 40 clips ahead for the collections you listened to or read last, goes past a clip it can't narrate instead of stopping there, and moves on as each clip ends when the app is awake. Android only.
- Word filters are no longer lost when a phone on an older Waypage syncs: a library with filters asks those phones to update first, and if one syncs anyway, the next sync here brings the filters back.

## [1.76.0] - 2026-12-10

### Added
- A story's status (Ongoing, Completed, On hiatus…) now comes from comix.to titles, and from sites with no rule of their own: any page that says it in its JSON-LD, its page data or a Status row. The cover refresh keeps it too.
- Filter: hide words, or show them as stars (*), while you read, and cut everything after an expression such as A/N, to the end of the paragraph or of the page. One list for every clip and one for each clip, which adds to it. In the Aa sheet's new Filter tab, in Settings, Reading, and from a selection. The saved clip never changes; the lists sync.
- Aa › Layout: switches for the Filter tab and the Narrate button, like Auto-scroll's, for each kind of clip.
- Hebrew for every new term of the filter.
- Filter: Undo on the message after filtering selected words.
- Filter: a word can catch its disguised spellings too, such as p-A- n-d-A-n-0-v-e-1、(c)om for pandanovel.com: letters split by dots, dashes, spaces or invisible characters, capitals, 0 for o, 1 for l and other look-alikes, full-width letters. Filtering a selection that looks disguised turns it on by itself.

## [1.75.0] - 2026-12-06

### Added
- Layout has an Auto-scroll button switch. It is on for comics and off for clips, notes and PDFs, set for each kind. While it is on, the reader's bar has the button (beside Narrate on a clip) and Aa has an Auto-scroll tab; switched off, both go.
- Find chapters reads a story's chapter list to its end when the list's page buttons are run by the site's script, not links: the Android app draws the page out of sight and clicks through it, up to 40 pages. iOS and the web copy read the first page and any pages that have links, as before.
- A series' Put in a collection sheet has a New collection… row: type a name, Add, and the series is in the new collection. A collection with only series in it opens on them, and can be renamed or removed.
- Wuxiaworld novels: paste a novel's link to list its free chapters oldest first, save them and follow them with Website sync. A chapter keeps the translator's thoughts as a quote. Locked chapters (Karma, VIP, advance) are left out. Android and iOS only; not built for the web copy.

### Changed
- Find chapters says which page of a list it's reading when the list goes over several pages.

### Fixed
- Find chapters finds every chapter on readnovelfull, novelbin and their mirrors, not just the first 30 or the story's tags, and on NovelCodex, where it found none.

## [1.74.1] - 2026-12-03

### Fixed
- A library Waypage can't read when it opens (seen once right after an update) no longer shows as empty: it tries again, and if it still can't, it says so and changes nothing. Sync also stops before deleting a big share of your clips from every device, and asks: Get them back, or Delete them everywhere.
- Narrate on the Continue reading card now starts narrating: a tap on it only opened the clip. In a big book still opening, it waits for the whole book and then reads on from your place, instead of stopping after a few chapters.
- Narrate: on a book whose paragraphs are separated by line breaks, the background behind the paragraph being read no longer covers the bottom of the line above.

## [1.74.0] - 2026-12-03

### Added
- Drawn highlights take a note: in Draw, Select a highlighter stroke and tap Add a note. It gets a colour, a note and tags like a highlight, its own row in Highlights, and opens with a tap while reading.
- Page view's ⋯ menu has Background for new pages: pick Blank, Lines or Squares for the pages a note adds from now on. The pages already there keep theirs.
- Page view can move pages: select them, tap Move, then Move here under a page (or To the start). Their drawings go with them, and Undo puts them back.
- A note's top bar has a Page view button, and Page view has an Undo button that takes back the last Move, Paste, Delete or Background (the Moved and Deleted messages no longer carry Undo).

### Fixed
- While Narrate reads, the time left at the bottom of the reader now counts at the voice's pace and speed, the same way the phone's player, Bluetooth and Android Auto do. Before, it counted at your reading pace, so it could show half the time or less.
- In a note shown as Pages, tapping a sheet in Page view now goes straight to it. Before, the page could stop half-way between two sheets, or later taps turned to the wrong sheet until you left the note and came back.
- Narrate with Piper's UK English voice (Cori) no longer mumbles on a sentence of one or two words, like "The Premas." or "Yes." at the end of a paragraph.

## [1.73.1] - 2026-11-30

### Changed
- A chapter that has to be drawn again says which try it is on ("Letting the page draw itself, try 2"). A draw that comes back slow, short or not at all is noted under Settings › Report a problem. Android only.

### Fixed
- Typing a number or a name in a collection no longer goes wrong when the list redraws while you type: a number typed over a selected one isn't mixed into it ("5,5" over "2" saved as 5.52), and the keyboard stays open on the name.
- A comix.to chapter saved with the phone locked no longer sits on "Letting the page draw itself" for good, or comes back "Only 3 of 159 pictures loaded". Saving now keeps the phone awake for as long as it takes, and every picture of a chapter is found at once, without scrolling the hidden page. Android only; the hidden browser doesn't exist on iOS or the web copy.
- Saving no longer pauses when you switch to another app or lock the phone: Android had been freezing the part of the app that does the saving until you came back. Android only.
- When the hidden browser that draws a page stops on its own, the save fails with Try again instead of closing the app. Android only.
- Narrate's small window outside the app moves on through a long paragraph: once the voice reaches words below the cut, it shows them after "…", so you can tell it's the same paragraph going on.
- Coming back from the small window no longer lands far below where the voice is: the page holds still while small, then comes to the paragraph being read.

## [1.73.0] - 2026-11-29

### Added
- Narrate has a Pauses slider for Kokoro and Piper voices, beside Speed: from half to twice the usual pause after each sentence and paragraph. It shows only when one of those voices is picked, since the phone's own voices set their own pauses.
- Sync now checks that this Waypage can follow how your synced library is stored. When a later release changes that in a way an older one could lose data with, the older device asks you to Update before it syncs, or lets you Sync anyway. It never asks for an ordinary version difference.

### Changed
- Narrate: next and previous work again while a paragraph is still loading (Kokoro, Piper). Each press stops what was loading and moves one paragraph. The paragraph it moved to lights up and scrolls into view straight away, in the reader and the small window.
- Narrate: while a paragraph loads, a light streak runs over its letters, line by line, until it starts speaking. There's no streak when animations are off.
- Narrate: Android Auto, the lock screen, the notification and Bluetooth show "Loading…" while a paragraph takes a moment to load, so a press of next doesn't look like the reading stopped. Android only.
- The Android app downloads much smaller: an update fetches only the parts for your phone's processor, about 30 MB instead of 125. The release page still has Waypage.apk, which works on every phone. Android only.

### Fixed
- Narrate with Kokoro and Piper voices pauses the same way for every voice: a short pause after each sentence and a slightly longer one between paragraphs. Piper used to run paragraphs together, and Kokoro's sentence pauses were longer than its paragraph ones.
- Translating a clip no longer counts past 100%; the percent ran about twice as fast and went up to 200%.
- Narrate's Voice list shows only the speech engine picked above it: with Kokoro picked it no longer lists the Piper voices too, and with Piper picked, no Kokoro voices.

## [1.72.0] - 2026-11-28

### Added
- Dim page, in the reader's Layout settings for clips and notes and in Settings › Reading: a slider that darkens the page for reading in the dark, the bars a little less. It works in the app and the web copy.
- In a note, the Draw bar can be tucked away with the small arrow tab on its top edge. It shrinks to one round button in the corner, showing a pen and your colour, and the pen keeps drawing. Tap the button to bring the bar back. The button is small and can be dragged anywhere; it snaps to the nearer side and stays there. Waypage remembers which you chose.
- Highlights: hold a tag (or right-click it) to rename it everywhere or delete it. Rename changes the tag on every highlight and comment bubble that has it, and a name another tag already has merges the two. Delete takes the tag off every highlight and keeps the highlights; Undo puts it back. The tag on a bubble inside a PDF or note changes in Highlights at once, and in the file the next time it opens.
- Highlights: the colour chips work like the tag chips. Pick several colours at once, with a filter button for any of them or none of them. Hold a colour to give it a label of your own (such as "Important", shown wherever the colour's name is, kept on this device and not synced) or to remove it: its highlights turn yellow and stay, with Undo.
- Highlights: hold a highlight (or right-click it) to pick several. Select all picks every highlight the filters show; Tags adds or removes tags on all picked highlights (a tag on some shows how many); Delete removes them, with Undo. On a computer, Ctrl or ⌘ + A picks all, Shift-click picks a range, Delete deletes and Esc leaves.

### Changed
- Every clip in a collection now has its own number, and sorting only changes the view: sort by title or date and each one keeps its number. Newest, Continue and Last read always go by the numbers.
- A new clip gets the number after the highest; a Website sync chapter gets its place in the site's list, so one deleted and saved again comes back as the same number. A clip taken out and put back gets its number back too.
- Sort's Custom drags clips to new numbers or lets you type one (2.5 sits between 2 and 3; a number that's taken swaps). Edit has Renumber from 1 to close the gaps.
- Reading on, listening on, reading on in a file opened from outside Waypage, and opening Feeds now sync as a small progress file instead of the whole library, so sync uses much less data. A device on an older Waypage still gets your progress, a little later.

### Fixed
- Sync uses far less mobile data and no longer looks busy all the time. Every sync downloaded the whole library from GitHub even when nothing had changed (at least every 5 minutes while Waypage was open), and every pause while reading, or every paragraph Narrate read, started a sync that sent the whole library back up. Now an unchanged library costs almost nothing to check, and where you are in a clip goes up within 5 minutes while you read or listen, and at once when you leave the clip or Waypage.

## [1.71.0] - 2026-11-27

### Added
- Android Auto: the Collections tab is now Collections/Series. It starts with All, every collection and series A to Z (up to 60), then your starred ones, then the 8 latest. One that is only under All opens with its Continue and Newest, not its whole list. Android only.
- Android Auto, the lock screen and Narrate's notification show a progress bar while Narrate reads, with time gone and time left. The times are estimated from the text's length at the reading speed, and set right at each paragraph. Dragging the bar goes to the start of the paragraph at that point. Android only.

### Changed
- A collection's order is set in one place: Sort, beside the list's head (Custom, Chapter, Release date, Date added, Title). Pick a sort again to turn it round, so Date added picked twice puts the newest first. Custom brings the handles to drag clips into your own order, with Done to finish. Edit no longer has Sort by or the handles.

### Fixed
- Website sync no longer counts or saves chapters earlier than the last one you have, even ones you never deleted (a story started part way in). Save earlier still saves them.
- Sync merges off the main thread again, so a sync with a big library no longer holds up taps while it merges. Since 1.68.0 the merge's background helper failed as it started (logged as "t is not defined"), and every merge ran on the main thread instead.

## [1.70.0] - 2026-11-27

### Added
- New chapters with the app closed: every few hours the phone looks at each linked collection's contents page and, when it lists chapters you haven't got, says so in a notification (one per collection, with how many). A tap opens the collection, which checks itself. Turn it off in Settings › Notifications › New chapters; it follows Check for new chapters and the Wi-Fi only setting for saves. Sites behind Cloudflare are read through a hidden browser. A contents page that lists chapters oldest first over several pages, or a blog's dated posts, still waits for the daily check in the app. Android only; not built for iOS or the web copy.
- Website sync › Translate chapters: pick a language and each chapter of the collection translates itself on this device as it opens, under the text or instead of it (Show). The languages download when you pick, so it works offline after. Where Translate this clip works (Android, iPhone with iOS 18, Chrome on a computer).
- Syosetu (Shōsetsuka ni Narō) in Discover › Sites: Japanese web novels posted by their authors, by Popular this week, Top rated, Most bookmarked or Latest updates, and genre, or searched. A serial saves as a collection or series and Website sync follows it (every page of its contents, the author's notes before and after each episode set apart). Pairs with Translate chapters.
- A collection's Continue button has a Narrate half, the speaker at its end. It narrates the chapter Continue opens, from where you left off, or the first one from its start once the collection is all read. It isn't shown for audiobooks, comics, notes or PDFs shown as pages, nor while that chapter is already being narrated.
- Find chapters and Website sync read a comix.to title's chapters, every one from chapter 1. Each chapter there is posted by several scan groups, so Waypage reads the most complete one (the group in the link, `?group_id=`, or an official group when it has nearly all) and fills the chapters it skipped from the other groups, so a collection has no holes; a whole volume posted as one "chapter 0" is left out. A title the site gave a new address is found again by its name, and its collection carries on there. The collection stays with its group when it checks for new chapters, and a check reads only the newest page. Android only; not built for iOS or the web copy.
- A comix.to chapter saves as a comic with all its pictures: every panel is found (the site shows them as you scroll) and kept on the device. A chapter that comes up short says how many pictures loaded and offers Try again, instead of being kept half done. Android only.
- Find chapters shows how far it is: a bar and the stage in words ("Reading Official: page 12 of about 26, 240 chapters"; "The site asked to slow down. Trying page 13 again in 5 s"), under its button and as a card in Downloads with Stop. On Android the same words and bar are in a notification, and it keeps reading while Waypage is put away; if the screen was closed, a message says "Found 510 chapters of …" with Open.
- comix.to's firewall turns a request away now and then. Waypage paces its page turns and asks again for a turned-away page within seconds, so a chapter no longer fails to save for it and a long title is read in full. Android only.
- Continue reading has a Narrate button on the card's far side. It opens the clip where you left off and narrates from there, with the voice you picked for its language. It isn't shown for audiobooks, comics, notes or PDFs shown as pages, nor while that clip is already being narrated.
- Save the narration on iPhone: a clip or book is spoken into sound files by its Narrate voice (Kokoro, Piper or one of the iPhone's own), to listen to as an audiobook.
- Show in folder on iPhone opens the Files app where a file read from outside sits.
- Settings → About → Changelog: an app on a build that isn't a release yet (Unreleased builds, or a test build) lists what it has beyond its version on top, under **Not released yet**, with You have this beside it. English and Hebrew. Android and iOS apps only: the web copy reads CHANGELOG.md as committed, so it shows releases as before. Release builds look as before.
- Two more covers for a collection: Stacked (two pictures, one above the other) and Side by side.

### Changed
- A collection's Add is now its own + button in the top bar, beside ⋯, instead of an item in the ⋯ menu.
- A collection's ⋯ menu now says Add, and it adds what the library's Save with options does: a file (a book, a PDF, a comic, an audiobook…), a folder, an audiobook folder (in the app) or a new note, as well as links. Whatever it brings in joins that collection or series; a folder of audiobook folders becomes its own series inside the collection.
- On a site's page in Discover › Sites, the All, Sites, Feeds and Newsletters chips step aside to give the site more room; they come back with the site tiles.
- Discover › Sites opens on every site as a tile, grouped into Web fiction, Fan fiction, Comics and Libraries, each with a line on what it is. A tile opens that site's page: its lists as chips, the genre picker, and its covers without the site's name on each one. Back returns to the tiles.
- A drop-down list longer than its menu shows a scroll bar on its inner edge and fades out where there's more.
- Website sync is now Edit's second tab: a collection's Edit has Collection and Website sync tabs, and Website sync left the ⋯ menu (the page's "Save N new chapters" button still saves new ones). On the Website sync tab the link comes first.
- Edit's Collection tab: the name takes the full width (no cover or progress at the top, since the cover's choices are below), Status sits after the cover and is hidden while "Status from the site" is on.
- Sort by is a drop-down at the top of the chapters' card in Edit. The chosen sort shows ↑ or ↓; pick it again to turn it round. Any other order says "Your order".
- The selection menu's Narrate button just says Narrate (Play on a clip with its own sound).

### Fixed
- Narrating with the clip closed (from the bar on Home) or with the phone locked now keeps your reading place where the voice is, so the clip opens there next time. Before, the place stayed where the page was last on screen.
- On iPhone, a dark theme no longer flashes the light background while the app starts.
- In Hebrew, Discover's chapter counts read ".ch 34"; they read "34 ch." again.
- A mosaic cover kept showing a clip after it was deleted or moved out. Mosaics are drawn again when the clips they show change, and go back to Automatic when fewer than two pictures are left.
- In Hebrew, a chapter with an English title had its size or time on the other side from its title.
- A collection, series or feed can have a long name now, up to 200 characters. It was cut at 32. Long names end in "…" on cards, chips and pickers, and the "Previous in" and "Next in" cards in the reader keep them to two lines.
- Scrolling a long drop-down (Discover's site picker, for one) no longer moves the page behind it, and pulling it down at its top no longer reloads Discover and shuts it.
- Narrate: pressing next or previous while the next paragraph is still being made (Piper, Kokoro) no longer piles the presses up and skips several paragraphs once the sound comes. A press that can't happen yet is dropped, from the app, the notification, earbuds and the car.
- Narrate with Piper or Kokoro no longer jumps to the next paragraph on its own a few seconds into one that took a while to make.
- Piper and Kokoro no longer mumble briefly after a sentence that ends in a quote mark.
- A collection's Website sync tab lists its chapters one by one, even when the collection is shown as a grid.
- Catalogs and WebDAV: when a catalog's or server's address is changed on one device to a different server, your other devices no longer keep its old password for the new address. They ask for it again. The same server at a new folder, or moved up to https, keeps it as before.

## [1.69.0] - 2026-11-21

### Added
- Find the book checks what it finds against the narrator: with a transcript model, a minute of the audiobook from where you are is tested against the first five books found, and each says Same words, Another translation or Doesn't match, the best first. Each shows its translator where the site names one. It searches Wikisource too; a Wikisource text comes in as one EPUB book to read along with. Android only, like transcripts.
- When the narrator leaves the book for four minutes while you read along (another translation, or a part this edition leaves out), a card over the player offers Show the transcript or Find another book. The book is remembered, so The book under ⋯ › Read along goes back to it.
- A zip of MP3s (or other sound files) added with Add a file becomes one audiobook, its files in name order as chapters, played from inside the zip. Only zips whose sound files are stored as they are; a compressed one says to unzip it and add the folder.
- Sync transcripts, in Settings › Audiobooks: an audiobook's transcript syncs with the book, so another phone reads along without writing it again. On by default when Sync is on.
- Android Auto: a Collections tab. Your 8 latest collections and series, each opening with quick starts (Continue, or Start for a new or finished one, and Newest), then its clips and audiobooks in order. A long series brings its first two, the newest and the stretch from where you left off, not all of it. Android only.
- Android Auto: Next clip and Previous clip now go through the clip's collection or series in order, also when the car started it with the app closed (they used to go to the next under Up next). An audiobook's Next chapter after its last chapter goes on to the next book in its series, and Previous before the first goes back. Android only.
- Under a collection's or series' Continue button: Last read (the clip you read last, even a finished one) and Newest (the clip added last). One that would open the same clip as Continue is left out.
- A story in Discover (Royal Road, AO3, FanFiction.net, FictionPress, Scribble Hub, Wattpad, WEBTOON, Tapas, SpaceBattles, Sufficient Velocity, web serials, Wikisource) now has one Save button that asks how: as a collection, as a series, or as one EPUB file (CBZ for comics). The file is made from every chapter after they download and goes into Files, kept where Save in says, with no collection left behind. It doesn't follow new chapters.
- Save with options (Add clips) can now put clips into a series as well as a collection: the list shows your series and offers both New collection… and New series….
- Draw › Add › Note: drop a comment bubble anywhere on a clip, note or PDF, tap it to write a comment, and pick its colour and tags. The colours and tags are the highlights' own: a note's tag is offered on highlights and filters Highlights too. In Highlights a note shows as its comment, in its colour with its tags, beside the highlights (not as a drawing), and Copy all includes it. Hold a bubble to move it, or drag it with Select. Bubbles sync with a clip's drawings. They are not in a copy of a PDF, or Save as PDF, yet.
- Audiobooks on iPhone keep playing with the screen locked, with back and forward on the lock screen and earbuds, the sleep timer and the chapter under the title.
- Audiobook transcripts on iPhone: download a model in Settings › Audiobooks, and the phone writes the transcript a little ahead of where you are, so a book reads along with its text. The same models as Android.
- Kokoro and Piper voices on iPhone: download them in Settings › Narrate › More speech engines, and Narrate reads with them, also with the screen locked. They're Waypage's own, so other apps on the iPhone can't use them. The app is about 25 MB bigger for it.
- Website sync › Keep (All, 3, 5 or 10): a collection keeps that many unread chapters on the device. Read chapters are deleted and the next ones saved in their place, when it checks for new chapters. Highlighted, noted, drawn-on and favourite chapters are never deleted.
- A series or collection's Edit page has a Status row, to set where the story stands yourself when its site doesn't say (a blog like The Zombie Knight Saga). It syncs.
- Website sync has a "Status from the site" switch. Turn it off and your own pick shows instead of the site's word.
- Series and collections kept in step with a site show where the story stands there: Completed, Ongoing, On hiatus, Stubbed, Dropped or Inactive, as a tag on the cover (in the line under the name in a list) and beside "Series" when it's open. Royal Road, Archive of Our Own, FanFiction.net and Scribble Hub say it; Website sync's check keeps it current.
- A story read to the end that's still being written says "Caught up", not "All read".
- Save the narration: a clip or book spoken by its Narrate voice (Kokoro and Piper too) into sound files kept on the phone, which the clip then plays. Narrate's button plays the saved sound, with the audiobook player's speed, chapters and sleep timer, and the words light up as they're heard. A collection's ⋯ saves one for each of its clips, and the car plays them too. ⋯ › More has Save the narration again and Remove the saved narration, and Settings › Storage removes every saved narration at once to make room. It's saved in the background with a card in Downloads (Pause, Stop); with Kokoro or Piper it waits while Narrate reads something else, since both share the engine. The sound files stay on the phone: they never sync and aren't in any backup. Android only; not built for iOS or the web copy (a browser can't record its own speech).
- In Scroll, dragging a selected drawing or picture to the top or bottom edge scrolls the page along with it, so you can put it on another page. The scroll builds up and eases off smoothly.
- Hold the pen still for half a second at the end of a rough line or circle to make it a straight line or a clean circle. A line's end follows the pen until you lift it, and a circle moves with it. Turn it on or off in the reader's settings, under Draw.

### Changed
- A sharper app icon: the same open book, road and sun, redrawn with curved pages, a page edge, a wider road that narrows toward the sun, and the sun rising behind the book.
- Stories with no cover on their site (AO3, the forums, most of FictionPress) show a cover card of their own: the site, title and author on a colour picked from the story, the same each time.
- A Discover story's Save asks just two things: Collection or series (picked on the Save with options page that opens, with your collections, your series, New collection… and New series…), or EPUB file.
- Narrate with Kokoro or Piper makes up to about a minute ahead, not just the next paragraph, so a long paragraph after a short one no longer starts with a pause.
- Website sync looks like Settings now: New chapters (the count with Save and Check, and Keep on this device), Save more and Synced with (one Refresh button: it reads the link again, or unlinks when the box is empty) each sit in their own group, one row each. Keep is a drop-down (Every chapter, 3, 5 or 10 unread). While chapters save, Save next shows only Pause and Stop.

### Fixed
- Android Auto: Next clip and Previous clip (and an audiobook's next and previous chapter) had the same arrows as the paragraph buttons, so beside them it looked like previous and next were swapped. They now show a list with an arrow. The car's tab names follow the app's language. Android only.
- In Hebrew, the ⋯ menus of a collection, of Highlights and of Select opened partly off screen. On a phone on its side, a collection's ⋯ menu now scrolls instead of running off the bottom.
- A chapter you deleted from a Website sync collection (or any series) came back as a new chapter, and Save new saved it again. Deleted chapters now stay deleted, also when they were deleted on another device.
- Website sync no longer runs off the right edge on a phone; Unlink and the note under the link were cut off.
- Typing in a search box right as a sheet closes (Audiobookshelf's sign-in, say) no longer sends the letters into the closing sheet's fields.
- Drawing in Pages on a PDF or a note no longer moves or turns the page under your pen or finger, and what you draw or erase stays on the page you are on.
- With Draw on in Pages, pinching zooms the page where it is and you can keep drawing on it, instead of opening the picture viewer. The page stays locked: zooming never shows another page. Sweep two fingers sideways to turn, which locks to the new page.
- Dragging a selected drawing or picture to the side of the screen in Pages and holding it there for a moment carries it to the next page.
- Zooming in Pages now keeps the spot under your fingers, as in Scroll, instead of drifting off to the right.
- A note's new sheet in Pages is now laid out like the others.
- On a small phone (320 px), the picking bar's Collection and Mark read ran into each other, and the Draw bar cut off the pen and Done at its ends.
- With the phone on its side, the app lock's title and Forgot passcode were off the screen. They now sit beside the keys.
- On a tablet or computer, Stats and Anki had no name at the top of the screen.
- In Hebrew, the picking bar's Tags, Collection, Edit and Delete, the reader's Back to where you were, Read next and Shortcuts, and the Offline pill stayed in English.
- With Audiobookshelf turned on, the app could start with it half loaded, so a book from your server might not play until the app was restarted.
- Save in shows only when it matters: a Discover story saved as a collection or series, or a book added as clips, no longer shows a Save in pick that did nothing.

## [1.68.0] - 2026-11-19

### Added
- A comic's Auto-scroll settings have a Hold at the end to go on switch: scroll down past the end and hold for half a second, the next card filling as you do, and the next chapter opens.
- Tags on highlights. Open a highlight and add tags under its note; they show on its row, and the Highlights place can show just the highlights with one tag. Highlight tags are their own list, apart from your clips' tags, and go with the highlight to your other devices, backups and Copy all.
- In Highlights you can pick several tags at once. A highlight shows if it has any of them; the filter button at the end of the tag row changes that to all of the tags or none of them.
- Page view for notes, in the reader's ⋯ menu above Save as PDF: every page of the note in one column, with the page you are on at the top. Tap a page to go to it.
- Hold a page to select it, tap more to add them, then Copy, Paste (below the last selected page, in this note or another), Delete (with Undo), Share, Save as (PDF or picture) or change the Background to Blank, Lines or Squares. Drawings stay where they are.
- Settings › Report a problem › Recover Notes and Highlights looks through your library for highlights and drawings an update left behind. It lists them by clip, puts back the ones with a safe place (a highlight that moved, drawings past the end of a clip, a PDF shown as text that has drawings, a note missing its sheets), and lets you open, copy or delete the rest.
- Recover also has Look for deleted notes. It finds Notes that are gone from your library but still in GitHub sync or on this phone (an older version's sync deletes Notes), shows their sheets and strokes, and brings each back as a new note.
- A Tag row switch in the Library's View options and Settings › Library hides the row of tag chips under Show and Order, or brings it back.

### Fixed
- A highlight that spans two paragraphs, or whose text has doubled spaces, is found again when a clip's paragraphs have shifted, instead of showing "Not found in this copy of the clip".
- A clip set to Live stays Live: the next sync, or restoring a backup, turned it off again.

## [1.67.0] - 2026-11-18

### Added
- Settings › Edit clips is now Find and replace, and it edits files read from where they are, too: EPUB, Kindle, FB2, Markdown, text, HTML and email. Pick All files, a collection, or files picked in the library. Only Waypage's copy of the words changes; the file itself stays as it is, and the change stays on that device. PDFs and comics aren't offered: a PDF shows its printed pages, and a comic has no words.
- Follow a GitHub repo in Feeds: paste any link to the repo and you get its releases (or its tags, if it has never made a release). The feed is named after the repo with its owner's picture, keeps a month of releases, and each release's row says what it brings ("6 added · 3 changed · 3 fixed"). A commits feed is still followed if you paste its own address.
- Series: a collection can be made a series from its ⋯ menu (Make it a series, and back with Make it a collection). Series have their own section in the library under Collections, and in the sidebar. A clip's Collection picker lists both, and has New series….
- A series can sit in a collection (Put in a collection, in its ⋯ menu). The collection shows its series above its own clips, and the series says which collection it's in. A collection holding series asks before it becomes one, since they move out.
- Series apart, in the library's View options and Settings, Library: turned off, series sit among the collections.
- Add an audiobook folder that holds a folder per book (Book 1, Book 2…) makes a series with one audiobook each. A folder of sound files, or of one book's CD1, CD2 or Disc 1, Disc 2, stays one audiobook.
- Without series (an older version, or another device on one), a series shows as a plain collection and nothing moves.
- Tags are easier to reach. On a phone they show as a row of chips under Show and Order; tap one to see its clips, tap it again for all. On a big screen the sidebar's Tags have an Edit link.
- Settings › Library › Tags lists every tag with what it's on (a collection counts once). Tap one to rename it, merge it into another (rename it to a tag you already have), show its clips, or delete it (the clips stay; Undo puts it back).
- A clip's ⋯ sheet shows your tags as chips: tap to add, × to remove, + New tag to type one. No more drop-down.
- A collection has a Tags sheet (its ⋯ › Tags, or tap the tags under its name): a tag there goes on every clip in it, and Tag new clips too sits there now.
- A page's own tags are read on every save, not only from story pages: Royal Road, AO3 and Scribble Hub as before, plus a page's article tags, schema.org keywords, Parse.ly tags and a post's tag links (WordPress, Blogger). They're offered on the clip under "From {site}", a tap each. Settings › Library › Tags › Site's tags picks Suggest (the default), Ones I have, Add all or Off.
- A collection keeps its story page's tags, and Website sync refreshes them, so a story saved before can still pick them up from its Tags sheet.
- Adding a book from Discover (Project Gutenberg, Standard Ebooks, a catalog) offers its site's tags with a switch, as Save with options does for stories.
- Settings → About → **Unreleased builds** (Android, this device only): the update check also offers the newest build of main, every change once it's merged, before it's a release. It's named by its commit ("Waypage build 4f2c9a1 is out") and downloads like an update. Off goes back to releases only. These builds aren't on the Releases page.

### Changed
- A GitHub release opens and saves as just its notes, titled by the release ("Waypage 1.65.1"), without GitHub's header and assets around them.
- Continue reading shows a series' cover, and a clip in a plain collection as itself.
- A collection or series of only files lists them under Files, not Clips, and one of only audiobooks counts them heard, not read.
- A clip's Collection row is now Part of, since it lists series too.
- A collection's "Show as covers" is now "Show as a grid". Until one is picked, a series shows as a list and a collection as a grid.
- The web copy deploys from GitHub Actions after the tests pass (`pages.yml`), as LifeLog's does, and serves the unreleased build under `unreleased/`.

### Fixed
- A live clip in a collection now says Live in the collection's list and covers, as it does on its library card.
- Turning Live on now shows the Live mark on the clip's library card at once, not only after the app restarts.

## [1.66.0] - 2026-11-17

### Changed
- In a clip's sheet, Live now sits under More, right above In other apps.
- In other apps (on a clip and in a collection's Edit) now says what it does.
- Tapping the version at the foot of the sidebar opens Settings › About.
- Pulling down the library now updates live clips too, like it checks Website sync collections. It says how many changed.
- Every menu now leaves the same quick way the drop-downs do: the ⋯ menus, a clip's menu, the reader's panels on a big screen and the drawing menus no longer shrink all the way back into their button.
- Find in a clip slides down over the reader's bar and back up when it closes, instead of cutting in and out.
- The drawing bar rises from the bottom and sinks back, and its menus grow out of their button; the colour picker fades in by the colour it was opened from.
- On a big screen, a link, note or look-up in the middle of the reader fades in like the other dialogs instead of rising from the bottom.
- In a collection, a clip that's removed, added or moved now shrinks away, grows in or slides to its place, as it does in the library, instead of the list jumping.
- The + on Discover and Feeds rows and the reader's Contents button dip under a finger like every other button.

### Fixed
- A catalog's username and password now go only to that catalog's own server. Before, they went along to any other site its feed linked a folder, book or cover to.
- Stop on a Kiwix pack, book or LibriVox audiobook that's waiting for Wi-Fi now stops it at once. Before, its card stayed in Downloads until Wi-Fi came.
- A pack or book you stop now says "Stopped." instead of "Couldn't download it".
- James Clear's 3-2-1 now saves without its footer: the book and calendar ads, "Follow me on social", the unsubscribe and postal-address lines, the site-and-date line and the "What else am I working on?" heading are gone. Every newsletter also loses its inbox-only footer (Kit's) and its open-tracking picture.
- Update from the site that failed and was tried again from Downloads now puts the new copy in place. Before, the retry downloaded it but left it out of the library.
- Update from the site works again on a clip whose last update failed. Before, the tap did nothing until the failed one was cleared from Downloads.
- Going back to a live clip's earlier copy no longer splits its reading time in Stats between the two copies.
- With reduced motion on, spinners flickered on every frame instead of breathing slowly.
- On the narrowest phones (320 px): a collection's long title broke mid-word, the reader's Text size row ran off the edge, and Margins (Narrow / Normal / Wide) ran past its card.

## [1.65.1] - 2026-11-17

### Added
- James Clear's 3-2-1 is in Discover's newsletters: sign up with your Newsletters address and each Thursday's email comes in cleaned up.
- James Clear's 3-2-1 newsletter reads cleanly: no logo, tagline, weekly greeting or banner lines, its 3 ideas, 2 quotes and 1 question as headings, and it's named James Clear instead of "Jamesclear".
- Live clips: turn on Live in a clip's menu and it updates from the site each time you open it, at most once an hour, when you're online. Good for a Reddit thread whose comments keep coming.
- Update from the site keeps the copy it replaced on this device. Undo on the toast, or "Go back to the earlier copy" in the clip's menu, brings it back.
- Stats keeps a deleted clip or file in "Most time", greyed. Tap it to save it again, open the original, or remove it from Stats. Its time stays in your totals either way.
- Saving the same page again, or bringing back the same file, picks up its old reading time and place in Stats.

### Changed
- An update that comes back much shorter, or only the start of a page that was whole, keeps your copy and offers "Use it anyway".
- An update that finds nothing changed keeps the clip as it was, so nothing new goes to sync.
- A collection's In other apps is now a switch in its Edit, no longer in its ⋯ menu.

### Fixed
- Newsletter emails no longer show their layout as boxed tables, blank lines or an empty heading at the end.
- Downloads that save as files (LibriVox audiobooks, Kiwix packs, books from Discover) no longer get stuck after the first file or at "Opening".
- Pause and Stop now work on those downloads.

## [1.65.0] - 2026-11-16

### Added
- Audiobookshelf, an extension (Settings › Extensions): your own Audiobookshelf server in the sidebar, with what you're listening to, every audiobook and its search. Play streams a book in Waypage's audiobook player, with read-along, and where you are goes back to the server. The password isn't kept, and sync takes the server to your other devices without the sign-in.
- Kindle highlights: import a Kindle's My Clippings.txt from Settings, Library, Import from another app. Each book's highlights and notes join the same book in your library, matched by title; books that aren't here are listed.
- Kiwix packs in Discover › Sites › Kiwix: whole sites in one file for reading with no connection (Wikipedia, Wiktionary, Wikivoyage, Stack Exchange, Gutenberg and more), by topic and language, with each pack's size. + downloads a pack where you pick (inside Waypage, Downloads, Documents or a folder you pick), and a big one can wait for Wi-Fi. A stopped download goes on from where it stopped.
- A pack opens in the reader at its main page, then at the article you were last on. Links between articles stay in the pack and Back goes back through them; Find searches the pack's titles; Save this article makes a normal clip, with its pictures and, for Wikipedia, its link and licence. A pack lives in Files, read from where it's saved: never synced or backed up. A .zim file from anywhere opens with Add a file too.
- Discover has LibriVox: free public-domain audiobooks, browsed by most listened, newest or genre, or searched. On Android, its + asks where to save it (inside Waypage, Downloads, Documents or a folder you pick), like Kiwix packs and books, then downloads its parts into a folder named for the book and adds them to Files as one audiobook, its chapters named, to listen offline. A long book can wait for Wi-Fi; the download shows in Downloads and can be stopped there.
- When LibriVox knows the book it was read from on Project Gutenberg, its EPUB downloads too and the audiobook reads along with it (Read along with the book, on by default).
- In a browser, a LibriVox book offers its zip of MP3s instead.
- WebDAV, a new extension: a folder of books on Nextcloud, ownCloud, a NAS or any WebDAV server gets its own place in the sidebar. Walk its folders, find a book by name, and add it to your Library to read offline; a picture beside a book with the same name is its cover. Sync takes the server list to your other devices, but a password stays on the device it was typed on.

### Changed
- The + on a Project Gutenberg or Standard Ebooks book always asks how to add it: as an EPUB file kept where you pick, read from there in Files, or as a collection with a clip for each chapter, which syncs.

## [1.64.0] - 2026-11-16

### Added
- Calibre, a new extension (Settings › Extensions): pick your Calibre library folder and its books show in the sidebar, with no server. Search them by title, author, series or tag, then read one straight from the folder or copy it into your Library. Its series becomes a collection in order and its Calibre tags become tags.
- Catalogs, a new extension (Settings › Extensions): add book catalogs (OPDS) such as Calibre, Calibre-Web, COPS, Kavita or Komga, with a login if they need one. They get their own place in the sidebar, Catalogs: open their folders, search them, and add a book's EPUB, PDF or CBZ to the Library. Sync carries your catalogs to your other devices but never their passwords: each device asks for one once.

### Changed
- Searching Project Gutenberg, Standard Ebooks and Wikisource from Discover › Sites works in the browser too, as browsing them already did.
- The app can reach plain http addresses, for book servers at home.

## [1.63.1] - 2026-11-16

### Fixed
- In Hebrew, the sidebar, the desktop panes and the reader's contents rail sit on the right and slide in from there; a screen comes in from the left. Swipes between feeds, the swipe that opens the sidebar, dragging the line between panes, and the picture viewer's arrows and keys all go the right way.
- Turning to the next clip in a collection slides the way the clip reads, whatever the app's language.
- A few words that stayed in English in Hebrew are translated: Continue and Start on a collection, chapters and followers in Discover, time left in Listen, highlights, and the text size.

## [1.63.0] - 2026-11-15

### Added
- Exporting a collection has a Chapter headers switch. Turn it off and each chapter starts straight with its text, without the clip's name, site and author on top, for a story whose chapters already open with their own titles. The book's contents still list every chapter by name. Works for EPUB, HTML, PDF and Markdown, and it's remembered.
- Exporting a collection can change the exported book without touching your clips. Pick the first and last chapter to export only part of it. Book details sets the book's title and author. Clean up the text lists paragraphs that repeat in many chapters (a site's "Previous Chapter / Next Chapter", a Patreon plea) for you to leave out, and has find and replace with Edit clips' rules (`A/N: *` removes an author's note). The title, author and clean-up are kept for the next export of that collection.
- Hebrew: every screen, button and message in Hebrew, right to left, with Heebo and Frank Ruhl Libre for its letters. Settings › Appearance › Language picks System, English or עברית; System follows the phone.
- Record timings, in Settings › Report a problem: turn it on, do the slow thing, and the report carries what stalled and which taps waited.

### Changed
- A collection's EPUB names the first chapter's author as the book's author, not the site.
- Animations now run on keel's shared motion engine, the same one LifeLog and new apps use. They move exactly as before.
- A big book opens at the chapter you were reading and loads the rest behind it: a 47 MB book shows your page in about 2 s instead of 10 on a slow phone. Narrate, Find and Highlights wait the few seconds until the whole book is in.
- A big book's Contents opens at once: the chapters around yours come first, the rest as you scroll (a 900-chapter list held the screen for half a second).
- Leaving a big book no longer stalls on the way back to the library.
- Taps in a big book no longer freeze the phone for seconds: the chapters far from the screen are kept out of what the phone reads from the page.

### Fixed
- A book opened from its collection in the reader (or by swiping to it) showed the book before's pictures, or blanks, until it was reopened from the library.
- A book's first pictures (its cover) could stay blank when it was opened right after another book.
- A very long book couldn't be scrolled or jumped past a point (chapter 600 of 840 in one), and a jump could slide a few screens once there.
- Leaving a book while Narrate was going could forget your place and reopen it near the start.

## [1.62.0] - 2026-11-15

### Added
- Add a folder, on the Add page: every book, note and comic in the folder you pick (and its folders) is added on its own, in a collection named after its folder. In the app each file is read from where it is; in a browser the files are copied in.
- Audiobook bookmarks. The bookmark button in the player marks where you are, with a note if you like. They're listed under the chapters, play from there when tapped, and sync with the book.
- Search the transcript: every time a word or phrase was heard in the whole audiobook, not just the chapter on the page, with the words around it. Tap one to play from there. Find in this clip opens it on a transcript, and so does ⋯ › Read along.
- Export the transcript as Markdown, with its chapters and the time each paragraph starts (⋯ › Read along).
- Draw in the margins: beside a clip's text, and beside a PDF page or a note's sheet. A drawing there stays next to its paragraph, and a narrower screen shows what fits.
- A book or PDF too long for one note (over 500 pages) asks which chapters, or which pages, to make the note from. It's measured first, so you don't wait for the whole book to be laid out before hearing it's too long.
- Comics export as CBZ: a comic clip, or a whole collection of comics in order, becomes one comic book file for any comic reader, with its title, series and right-to-left reading kept. CBR can't be offered, RAR files can't be written freely.
- iPhone: App lock can use Face ID or Touch ID, and while a lock is on the app switcher shows a plain page instead of what you were reading.
- iPhone: reading widgets (This week, Today, Days in a row) and a Collection widget; pick its collection with Edit Widget (iOS 17).
- iPhone: Translate this clip, on the phone with Apple's translation (iOS 18).
- iPhone: your Personal Voice (iOS 17) can read in Narrate; allow it in More speech engines.
- Save with options offers a story page's own tags when saving it as a collection (Royal Road, AO3, Scribble Hub, or any page that lists its tags), from Discover or a pasted link. One switch adds them all; it's off until you turn it on, and stays as you left it.
- Tag new clips: a collection can give its tags to every clip that joins it later (new chapters from Website sync or Next, or a clip moved in). Save with options turns it on with the tags you pick ("Tag new clips too"), and the collection's ⋯ menu turns it on or off.
- Stats has All time next to Week, Month and Year: everything since Waypage began counting, from every device, with a bar a month (a year once it's past two years), the totals, and the clips you've spent most time on overall.

### Changed
- The Add page's options are now Add a file, Add a folder, Add an audiobook folder (was Open an audiobook folder) and New note.
- An audiobook locked to Audible (AA, AAX) or Apple Books (M4P) says so, instead of "can't play this file".
- Stats calls Narrate and audiobooks together "Listening" (was "Narrated"), and an audiobook's own time says "listened".
- Waypage now has a Content-Security-Policy: the app runs only its own scripts, so a saved page or a bad link can't run code in it.
- Exporting a clip or a collection shows it's working: the button you pressed turns a spinner and says what it's on ("Chapter 12 of 48", "Packing the book…", "Making the comic…") over a bar that fills as it goes, instead of just greying out.
- iPhone: Narrate keeps the screen on, keeps the sleep timer with the app put away, and goes on to the next clip with the app put away, as on Android.
- iPhone: a deck turned into a PDF opens from where you saved it, and moving a big library copies the files natively, as on Android.
- iPhone: a page drawn by script on a site you saved signed in to now draws signed in.
- Google Drive backups now go through keel's shared Drive code, which LifeLog will use too.
- The log behind Report a problem is now keel's shared error log, the same as LifeLog's. Each entry also keeps the first lines of where the error happened, and the report includes them.
- Sync's requests to GitHub now go through keel's shared GitHub code, the same as LifeLog's.
- Where the app runs, and links to other sites opening in the phone's browser, now come from keel's shared code, the same as LifeLog's.
- The update check, the Test builds list and test builds in the browser now go through keel's shared code, the same as LifeLog's.
- In the browser, a file a test build's commit doesn't have now loads from the release instead of failing.
- The shared build tools, local server and setup-link QR code now come from keel, one copy kept with LifeLog instead of two.

### Fixed
- Export no longer offers "Page source" for a file, which has no page to fetch.
- Very big books open far faster. A 47 MB EPUB (900 chapters) opened at chapter 772 in about 90 s on a slowed-down test phone, now about 11 s; jumping to a chapter from Contents took 2.4 s, now under a tenth of a second.
- The local server (`node server.js`) only answers this computer, no longer serves files from a folder next to Waypage's whose name starts the same way, and no longer stops on a malformed address.
- PDF pages whose pictures are JPEG 2000, as many scanned books from the Internet Archive are, showed blank. They now show their pictures.
- Swiping between feeds in Feeds and Newsletters moved the search field along with the posts. It now stays put with the chips, and only the list slides.

## [1.61.0] - 2026-11-14

### Added
- Settings › Extensions, the last row of the top group (under App lock): features that stay out of the way until you turn them on. Anki is the first; turned on, it adds an Anki place to the sidebar, above Stats, where you make decks, study them (Again, Hard, Good, Easy, scheduled by FSRS, with Undo), browse and edit cards, and set each deck's limits, steps and retention.
- Select a word in a clip and tap the Anki button to make a card: its front is the word, the back is yours to write, and the sentence it came from comes with it, with a way back to the clip.
- Export a deck, or all decks, as a text file Anki can import, and import a deck from Anki (.apkg, exported with "Support older Anki versions" ticked), with its review history. On Android, the card sheet's Send to AnkiDroid hands a card to AnkiDroid.
- Anki's decks, cards and reviews sync through GitHub sync, with their own switch under Sync › What this device syncs. What you review on one device counts on the others (today's new cards too), and a card deleted on one is deleted on all.
- Settings › Extensions › Anki › Languages: download a language pack (German → English to begin with). With one on the device, the card sheet's Fill writes the back from its dictionary, and finds a word's headword from the form you picked (Häusern gives Haus).

### Changed
- Story page is now called Website sync. Link a collection to a site's
  contents page, or paste any of its chapters and it finds the contents
  page from there.
- Website sync reads chapter lists from many more sites, not only the
  ones Waypage knows (Royal Road, AO3 and the rest): lists split into
  volumes or arcs, lists where each chapter sits in a box of its own,
  lists spread over several pages, and chapters with names but no
  numbers.

## [1.60.1] - 2026-11-14

### Changed
- Sync history lists a version only when it differs from the one before it, not every save. Saves that only moved where you are in a clip or a timestamp are left out.
- The sidebar's Notes under Library sets Show to All notes, and Clips sets it to All clips, so each one lists what its name says whatever Show was on before.

## [1.60.0] - 2026-11-14

### Added
- Settings › Appearance › Sidebar: turn off the fold under Library, Feeds or Newsletters so each is a single row, and pick what heads Library's fold: the 3 favourites marked last, the 3 clips read last, or nothing.
- Swipe sideways in the reader to go to the next or previous clip in its collection. In Pages, turn past the last or first page to do the same. Switch it off under Aa › Layout › Swipe between clips.
- Sync history: in Settings, GitHub sync, a list of earlier versions of your
  library (when, how many clips, which device). Put back makes your library
  as it was then on every device: clips deleted since come back, clips saved
  since are deleted, and tags, collections, favourites, highlights and feeds
  go back, and so do your notes and drawings. Where you are in each clip and your
  reading stats stay. Tap a
  version to fold out what it would change (how many drawings are new here or
  erased since, how a note's sheets differ); only its Put back button puts it back. It shows
  what will change before it does anything, and the put-back is itself in the
  list, so it can be undone.

### Changed
- Library's fold in the sidebar shows 3 favourites at the top, not up to 6.
- Where a clip was saved from, and when, is said once: at its end, right under your time in it, with Read the original. The line over the title is gone.

### Removed
- The Search icon switch in View options. Library, Feeds, Newsletters and Discover always show the search field at the top, and the search icon in the top bar is gone. Feeds and Newsletters lose their View options button, which only held that switch.

## [1.59.0] - 2026-11-13

### Added
- Android Auto. Waypage is in the car's media apps, with three tabs: Continue (the audiobook and the clip you were last on), Audiobooks, and Up next (your 10 latest unfinished clips, narrated). Tap one and it plays with the phone in your pocket and the app closed. An audiobook shows its cover and chapter, and its chapters are the queue. Beside the paragraph buttons, Narrate has Next clip and Previous clip (the collection's next clip, else the next under Up next), and an audiobook Next and Previous chapter (or file, for a folder with no chapters). Ask "Hey Google, play <title> on Waypage" to start a book or clip by name. Where the car got to is back in the app when you next open it. With App lock on, the car lists nothing. A Waypage installed from GitHub needs Android Auto's Unknown sources setting (Android Auto's settings, tap Version ten times, then ⋮ › Developer settings).

### Changed
- Narrate and audiobooks show their cover on the lock screen and in the car, and an audiobook's chapter under its title as it goes.
- On a phone, the reader's top bar no longer squeezes the name in among its buttons. The name hangs in a bubble just under the bar, with the chapter you're in under it, and goes away with the bar as you read on. Tap the name to rename it, as before.

### Fixed
- A note's card shows its first page with what is drawn on it as soon as the note is made, after you draw on it, and after it comes in from another device, without opening it first. A card no longer keeps showing the older drawing.

## [1.58.3] - 2026-11-13

### Added
- A collection's cover can be a mosaic of its first two to four pictures. Picking it again draws it again from what's there now.
- Each clip, file, audiobook and note in a collection has its own star, at the end of its row or on its cover's corner, so it can be made a favourite without opening its menu.
- Narrate's Speech engine list has All: the Voice list then shows the voices of every engine on the phone, under each engine's name, and picking one switches to its engine. Picking one engine shows only its voices, as before.
- A new note made inside a collection (⋯ › Add clips › New note) joins that collection.
- A new note made while the library is filtered by a tag has that tag.
- Share reading activity: Settings › GitHub sync › Other apps. When it's on, sync writes what you're reading (title, author, how far, how long it is, when you started, last read and finished) and your minutes a day, reading and listening apart and by book for the last 90 days, to activity/reading.json in your own sync repo, so other apps you connect to it can use them. Off by default; each kind (books, audiobooks, comics, serials, articles) has its own switch.
- In other apps in a clip's or collection's ⋯ keeps it out of that file. Shown while sharing is on.
- Favourites in the sidebar, under Library with Collections and Clips: it opens the library's favourites, the favourite collections and every favourite clip. It's always there now, not only once you have more than six favourites.

### Changed
- A collection has an Edit button in its top bar: its name, cover and order in one place, with what each clip keeps beside it. Rename, Cover, Reorder and What's saved left the ⋯ menu for it.
- Favourite moved from a collection's ⋯ menu to a star in its top bar.
- Putting a collection in order is by the handle alone: the up and down arrows and the hint line are gone. From a keyboard, the handle takes the arrow keys.
- Try your pen moved from the Highlights sheet to ⋯ (the three dots on the right of the reader bar).

### Fixed
- A collection's What's saved counted the pictures inside its books as saved pictures. It now says what it holds by kind: clips (with their pictures and text), files copied in, files read from their folder, audiobooks and notes. Save again shows only when it has clips from the web, and counts only those.
- A clip renamed on one device and its text edited on another kept the old name after syncing. The rename now stays.
- A clip deleted on one device while it was highlighted, drawn on or edited on another was deleted with that work. The newer work now keeps it, on every device.
- A clip moved into two different collections on two devices now ends in the one it was moved to last, not the one that synced last.
- Two devices syncing the same edited clip at the same moment could each keep a different text for good. The losing copy no longer stays on GitHub under the winner's name; the winning device sends its text again.

## [1.58.2] - 2026-11-13

### Added
- "Keep playing when you leave the book" in Audiobook settings, off by default: the book stops when you go back or open another clip. On, it keeps playing, like Narrate's "Keep reading when you leave the clip".
- Reorder in a collection sorts by Chapter, Release date, Date added or Title; tap again to turn the order around. Royal Road chapters sort by release even when saved before dates were kept; other clips pick up their date when saved (or saved again) from a site that gives one.
- A collection can show its clips as covers instead of a list (⋯ › Show as covers), for a shelf of books. Kept on this device.
- A collection's cover in the library shows what it holds, a small mark for each kind: clips, files, audiobooks, notes.
- Library, Feeds, Newsletters and Discover each have a Search icon switch in View options. On, search waits behind the icon at the top; off, the search field is always at the top and the icon goes. It starts on everywhere but Discover, as before. Feeds and Newsletters get a View options button for it.
- A Stop button on the "Writing the transcript" notification, and "Stop writing" in the audiobook's Read along sheet whenever its transcript is being written. After Stop, nothing more is written until you play the book again or press Write the rest now.

### Changed
- An audiobook with no transcript yet shows its cover on the page, instead of an empty space.
- Audiobooks: "Write ahead while charging" is off until you turn it on. It was on from the start, so a transcript could begin by itself when the phone was put on charge.

### Fixed
- Audiobooks: the dot on the player's track drags. It follows your finger with the times, and the book moves there when you let go. Before, only a tap moved it. The track is also easier to catch.
- The time you've spent on a file sits right under its "Opened from" line, as one footer with one line above it, instead of two that read like the same thing twice.
- An audiobook no longer ends with "Opened from" its file name: the player under it already says what it is.
- Edit clips now finds words in link addresses, so you can find every link to a site (say oceanofpdf.com). Removing it takes the link away and keeps its words; Replace with rewrites the address.
- A space typed in Edit clips' Find also matches a no-break space or a line break in the clip, as Find in this clip does.
- Back to where you were no longer stays up for good after a link, Contents, a highlight, find or the skim bar. It goes once you scroll back to that spot yourself, or read on three screens past where the jump put you. Scrolling toward the old spot keeps it.
- The small window outside the app no longer pops up when you go home with nothing playing. It opens only while Narrate or an audiobook is actually playing, not when it's paused, was stopped by another app taking the sound, or ended while you were away.

## [1.58.1] - 2026-11-12

### Added
- Volume under Allow mixing, in Narrate and in Audiobook settings: 0 to 2× with normal (1×) in the middle, so the voice or book can sit under music or rise above it. Above 1× the Android app lifts the sound itself; on iPhone Narrate goes no louder than normal.
- While a transcript is being written, its words show up on the open page as each stretch is heard (every 10 to 20 seconds), not three minutes at a time.
- "Writing the transcript" in the phone's notifications while it writes, with how far the chapter has got.
- The chapter being written runs a light along its bar in the chapters list.

### Changed
- The audiobook player has no chapter name and hint above its bar any more; the chapters are in the list at the top.
- An audiobook added as a folder takes the folder's name, and the cover picture in the folder (cover.jpg, folder.png and the like).

## [1.58.0] - 2026-11-12

### Added
- Draw on anything: any clip, book, comic or file, not just a PDF. Drawing is part of Highlights: Draw on this clip in the Highlights sheet, Draw on the selection bar, or D. On words a drawing is pinned to its paragraph or picture, so it stays with it when the text size or layout changes; on a PDF's printed pages and on notes it is pinned to the page.
- Highlights lists drawings among the highlights, in order, each with a small picture of what was drawn and "Paragraph 4", "Picture" or "Page 12". Tap one to go there. The Highlights place shows drawings too, five per clip, then Show all.
- Drawings on a clip sync and go into backups with its highlights, stroke by stroke: two devices drawing on one clip keep both.
- Highlights and drawings on a file read from where it is now sync too. They show on another device only on the same file, known by its contents, not its name.
- Make a note from it, in ⋯, works for every kind of file Waypage reads: a PDF's own pages, a comic's pictures one to a page, and anything else set as pages. Drawings on the file stay on it.
- A drawing whose paragraph is gone after Update from the site says Not found in this copy, as a highlight does.
- A note's card shows its first sheet, with what is drawn on it.
- Notes go into backups whole, with what's written on them and their PDF, and come back with a restore. Google Drive's What goes in has a Notes switch of its own, above Feeds.
- A note over the 50 MB sync limit says so on its card ("Not synced, too big") and in ⋯, and stays on this device; Sync's Notes switch says notes over 50 MB can't be synced.
- GitHub sync has a Notes switch above Feeds in What this device syncs. With it on, each note goes up whole (its sheets, what is drawn and typed on them, pictures put on it and the PDF it was made from, up to 50 MB) and comes down on your other devices. With it off, notes are left as they are here and on GitHub.
- Notes: a page of your own to draw and type on. Save with options › New note asks for blank, lines or squares paper (each shown beside its name) and opens a note with the pen ready. A note grows as you write: drawing on its last sheet adds another. Notes have their own part of the library, above Files, and are always a scroll.
- A note's Aa has only Layout (All notes or This note, margins, brightness slider, theme, Dark note) and Auto-scroll, which goes on to the next note.
- Typed text on a note: Add › Text puts words on the sheet in view, in three sizes. Select moves, copies, cuts and deletes it, and Edit text changes it, all undoable.
- Opening a PDF offers Make a note as a third choice beside Keep a copy and Read from where it is: a copy of the PDF's pages you can draw on, in Notes, named as the file is. The PDF itself stays as it is.
- Show in the library has All notes once you have a note, listing them alone.
- ⋯ › Save as PDF on a note makes a PDF of its sheets with what is drawn, added and typed on them; the typed words can be searched.
- Rename a clip or a note: tap its name at the top left of the reader, change it where it is, and press Enter (or tap away). Escape leaves it. The name shows on a phone too, and the reader's top bar has smaller icons there (18 px in 38 px buttons) to make room.
- Rename a clip or note from the library: hold it and pick Rename (with Undo after). On a computer it's in the right-click menu too, or F2. The new name syncs to your other devices; the heading inside the saved text stays the page's own.

### Changed
- Notes sit above Files in the library and the side menu.
- A note written on two devices keeps what both drew, stroke by stroke, instead of the copy saved last.
- Markdown exports and Copy all list drawings as lines ("Drawing, paragraph 4"); Save as PDF on a note still has the drawing itself.
- The reader bar's pen is only on notes. Elsewhere Draw is in Highlights and on the selection bar.
- ⋯ › Drawings is gone: Try your pen and Remove all drawings are at the foot of the Highlights sheet, and Save a copy with drawings is in ⋯ on a PDF that has some.
- The selection bar says Mark (was Highlight) and Draw: both make highlights.
- A note can show as Pages, a sheet at a time like a comic: Aa › Show as, for all notes or just this one.
- Notes are no longer only on this device.
- Audiobooks have their own place in Settings, under Reading: Listening (how far back and forward skip, also on the lock screen; back a little after a pause; keep the screen on; allow mixing; the small window outside the app, as Narrate has) and the transcript models.
- An audiobook's page shows only the chapter you're in, and nothing where nothing is written yet.
- The chapters list shows a labelled Transcript line under each chapter, a bar and a percentage, and marks the chapter being written now.
- No "Tap a sentence" line on the player.
- Write the rest now, in ⋯: the whole transcript, every part not written yet, while the app is open.
- Read along, in ⋯, is one drop-down (A transcript, The book, Nothing) that shows only what that choice needs.
- An audiobook page with no words has no Highlights, Translate or Draw button.
- In an audiobook, the reader settings' Narrate tab is now Audiobook: the listening settings (back, forward, back a little after a pause, screen on, mixing, small window) and a way to Transcripts in Settings.

### Fixed
- In an audiobook made of several files, the transcript of the second file and on showed under chapter 1. Transcripts already written are put right when opened.

## [1.57.0] - 2026-11-12

### Added
- Audiobooks. Open an M4B or MP3 with Open a file, or a folder of them with Open an audiobook folder (Android). It plays from where it is, never copied in, and shows under Files with headphones on its cover. The player under the text has the chapter, a track through it, back 15 and on 30 seconds, speed and a sleep timer (the moon). The chapters, and the files of a folder, are at the top left like a collection's clips; Read along with is in ⋯. It goes on with the screen off, and the lock screen, earbuds and a car control it. Elsewhere in the app a small bar carries it.
- Where you are in an audiobook syncs, with its speed, what it reads along with and your fixes, by the file, like other files read from outside.
- Read along with an audiobook (Android). Find the book in Discover searches Project Gutenberg and Standard Ebooks for it and downloads the one you pick, or pick a book already in your library. The phone writes a transcript a little ahead of where you are and matches it to the book's words: the paragraph being read lights up and the word being said is marked. Select a word and tap Play from here to jump the sound there.
- A transcript of an audiobook with no book: its words, with the chapters as headings and paragraphs where the narrator pauses. Select a word heard wrong and tap the pen to fix it everywhere, now and as the transcript goes on.
- Settings › Reading › Transcripts: three models to download on Wi-Fi (Fast, English; Better, 25 European languages with punctuation; Most languages, Hebrew too), and writing the rest of a book while the phone charges. Never on a low battery or a hot phone.
- An EPUB with its own narration (Media Overlays) reads along by itself when it's read from where it is: press play.
- Pages in Draw are one surface: a line you draw from one page onto the next is on both, and so is a picture dragged over the gap. Erasing, selecting and undoing take it from both.
- When something is selected, Move to top and Move to bottom (arrows) put it in front of or behind the rest. What you drag always comes to the front.
- Draw has a Select tool. Draw a loop round your strokes (or tap one) to take them, then Cut, Copy, Paste or Delete them, or drag them somewhere else. Ctrl or Cmd with X, C and V and Delete work on a computer.
- Draw has a + for putting a picture from your phone on a PDF's page. Drag it, make it bigger or smaller by its corner, and it goes into the copy you save with drawings.
- Hold a colour in Draw to make it your own: a spectrum, a slider for how light it is, Hex and Red, Green and Blue, and an eyedropper that takes a colour from the PDF.
- Files read from outside sync what's yours on them: where you are, highlights, tags, collection, favourite and reading time. The file itself stays on its device; open the same file on another device and it picks up there.
- GitHub sync shows how much room is left in your waypage-data repo, out of GitHub's 5 GB.

### Changed
- The selection bar has one Highlight button on a phone or tablet. A tap highlights in the colour you used last, shown by a small dot on its pen. Hold it and the five colours open in a row under the bar (above it when there's no room): slide to one and let go. With a mouse, the colour dot beside Highlight (or a right-click on it) opens the same row.
- Keys 1 to 5 highlight the selected words in yellow, green, blue, pink or purple.

### Fixed
- A selection dragged to another page no longer vanishes behind it: it stays visible while you drag, lands on the page you drop it on, and always stays on a page. Anything an earlier test build lost off a page's edge comes back.

## [1.56.0] - 2026-11-10

### Added
- Draw on a PDF with a pen: the pen in the reader bar (or D) turns on Draw for a PDF shown as its pages, scanned or not. A pen, a highlighter in five colours and an eraser (the pen's own eraser end works too), five sizes (a small scale opens from the size button, and [ and ] change it), four pen styles (ballpoint, marker, fountain pen and brush, from the style button), Undo and Redo (Ctrl Z). The pen is wider as you press harder. On a touch screen only the pen draws (a pen's drag no longer scrolls the page, and its side button or eraser end erases: on Android the phone's own pen reading is used, since a web page can't see the button), so a hand resting on the page leaves nothing and a finger still scrolls and pinches; Finger lets a finger or mouse draw (not beside a pen, where a hand is resting), and a computer starts with it on. Drawings stay as you left them at any zoom, are kept on this device with the clip, and show in ⋯ › Drawings, which lists the pages and saves a copy of the PDF with them as ink annotations (the PDF itself is never changed).
- ⋯ › Drawings has Try your pen: a pad that shows what the page and the phone each say of the pen's touch and buttons, and Start test, which asks for ten things in turn (a finger, the pen, its button, a resting hand) and records a log to save or copy and send.
- On a Samsung tablet, the pen's side button held and dragged erases (One UI sends no touch for it, so it's read natively), and the pen's touch no longer pans the page just after it comes in range.
- Highlights on a PDF read from where it is: select words on its printed pages and tap Highlight, as in any clip. They go with the clip's other highlights (its Highlights sheet, the Highlights place, Copy all and Save all highlights), take a colour and a note, and show in Show as text when its words are found there.

### Removed
- The Highlights button in the reader for a comic or a scanned PDF, which have no words to highlight.

## [1.55.0] - 2026-11-09

### Added
- Search in Feeds and Newsletters: the bar's search button finds posts (by title, summary, feed name or site) and emails (by subject, summary or sender), in everything or in the feed or address picked. Leaving the place empties it, and / opens it from the keyboard.
- A View button in the library's top bar, as Discover has: it picks the library's layout (Shelf, One list or Grid) and turns Continue reading on or off, without going into Settings.
- Reader: a link's sheet has Read it here, which opens the linked page in the reader without saving it, as a feed post opens. Back comes to the page you were on, saved or not.

### Changed
- A change in Aa (or a pinch) that applies only to the open clip, book or collection now says so once, so the next clip opening in the usual look doesn't read as a reset.
- Narrate: Get more voices moved into More speech engines, which is now one page for every engine: the phone's own engines first, each with its Get more voices, then Kokoro and Piper. Narrate keeps one More speech engines button, shown on any Android phone with a speech engine.

### Fixed
- A sheet opened with a tap (a link's, ⋯, Discover's) no longer draws a blue focus line under its first row; it shows only when you use a keyboard.
- A collection exported as an EPUB now has the collection's cover as the book's cover: the picture you picked, else the one the library shows. Before, it took the first picture in the book, or a title card.
- Narrate's More speech engines in the reader opens that page over the clip again (on a phone it opened behind it), and Back goes straight back to the clip's Narrate tab instead of closing the clip.
- A page read before saving it (a Discover Wikipedia row, a feed post, Read it here) no longer says "saved Invalid Date" at the top; it shows just the site, and the footer says "From" the site instead of a saved date.

## [1.54.0] - 2026-11-07

### Added
- Collections: ⋯ › Cover sets a collection's cover, from a picture of your own or one of its clips' pictures, or back to Automatic. It syncs and goes in backups with the collection.
- Discover: a View options button (the sliders in the top bar) with a switch for Wikipedia today. Off, the section is hidden and Wikipedia isn't asked.
- Discover: Wikipedia today at the top, the featured article and the day's most read, in the phone's language when Wikipedia has it. A tap saves one.
- Discover › Sites: books from Project Gutenberg and Standard Ebooks, by list and subject, and searched. Add the book downloads its EPUB into the Library. Wikisource's texts too, saved as a collection when they come in parts. These work in the browser as well as on the phone.
- Discover › Sites: SpaceBattles and Sufficient Velocity, their fiction boards by latest, new, most replies or most viewed. A story saves as a collection of its threadmarked chapters.
- Saving: a SpaceBattles, Sufficient Velocity or Questionable Questing thread saves its threadmarks as chapters, each chapter its own post with next and previous.
- Saving: a Wikisource work saves its parts as a collection; a part keeps the work's name, author and next part.
- Saving: Lemmy posts (any server), Substack posts (on their own domains too) and LessWrong, EA Forum and Alignment Forum posts save with their comments as a tree.
- Saving: a link to an EPUB, PDF or CBZ file downloads the file and adds it like one brought in, instead of failing as a page.
- Discover: 25 more feeds (long reads, science, programming, fiction magazines, comics, world news, Hebrew news) and 3 more newsletters.
- Discover: PC Gamer and Mako (Hebrew news) feeds.
- Narrate (Android): Piper voices under More speech engines, one for each of 13 languages Kokoro doesn't cover well: Czech, Dutch, French, German, Greek, Persian, Polish, Portuguese, Russian, Spanish, Swedish, Turkish and Ukrainian, plus a US and a UK English voice for phones too slow for Kokoro. Each is about 67 MB. A downloaded voice reads its language from then on; the Speech engine list shows it as Piper.
- Settings › Credits: sherpa-onnx, Kokoro and the Piper voices.

### Changed
- A collection's page shows its first clip's picture as its cover when it has no other, as its tile in the library already did.
- Discover: tapping a Wikipedia today article opens it in the reader without saving it, the way a feed post does; save it from its ⋯, or with the + beside it as before.

### Fixed
- Opening the app no longer shows Paper for a moment and then eases across to your theme: the first frame is already in your theme. On Android the window behind the page, the status and navigation bar icons, and (with the phone in dark mode) the splash follow it too.
- The top bar no longer shifts on start: Search and Sync are in place from the first frame instead of arriving with the clips.
- "Opening your library" shows only when opening really takes a while (half a second), so a quick start doesn't flash it.

## [1.53.0] - 2026-11-06

### Added
- Comics in Pages: one page a screen, turned with a tap on either side, a
  swipe or the keys, the middle tap showing the bars. On a wide window two
  pages sit side by side, the cover alone. Comics keep Scroll until you
  pick Pages for them in Aa › Layout, apart from books.
- A manga turns right to left, picked by itself when its CBZ's ComicInfo
  says so; Aa › Layout › Turn pages changes it for that comic.
- Wide pages, in Aa › Layout for a comic in Pages: a two-page spread on a
  phone shows in halves (Split), or whole.
- A pinch or double tap on a comic page in Pages opens it in the viewer to
  zoom.
- Series: a CBZ whose ComicInfo names its series and number, or an EPUB
  with a series (calibre's or EPUB 3's), goes into that series' collection
  in volume order, however the volumes were added.
- With a mouse, clips and collections answer when you point at them: a soft tint, and the card or its cover lifts a little. Top bar buttons and sidebar rows tint and grow a touch too. Touch screens are unchanged, and Reduce motion or Animations off keep only the tint.
- Picking clips in a collection: a ⋯ beside Select all with Read,
  Unread (pick just those) and Previous (add every clip above the latest
  one picked).
- Images for feeds: in Settings, Saving, when Images is on Full images, a
  second pick sets the pictures for feeds you follow from then on
  (previews, full images or links only). A feed's own menu still changes
  that feed.

### Changed
- Speed for Narrate and auto-scroll now goes up to 4×, not 3×. On iPhone
  the voice itself tops out at about 2×; auto-scroll goes the whole way.

### Fixed
- Pressing a sidebar heading with a fold arrow (like Library) now lights the whole row, arrow included, not just the part before it.
- A message with a button in it, like "Saved, but the site kept the rest for subscribers." with Sign in, stayed on screen for good. It now leaves after a few seconds, or as soon as you press its button.
- Pages: the side margin no longer grows as you move through a clip, most
  of all when dragging the skim slider far. On phones whose screen width
  isn't a whole number of pixels, every page turn left the text a little
  further off, so the margin crept wider and the text ran to the edge.
  The last page also sat 20 px to the left; it is centred now.
- Tablets: a link, note or look-up opened from the text now appears in the
  middle of the screen, not in the top-left corner.
- Tablets: picking several clips no longer draws Tags, Collection, Mark
  read, Edit and Delete over Cancel and Select all. Under 1280 px wide the
  actions sit in a bar along the bottom, as on a phone; the one bar at the
  top stays on wider screens.

## [1.52.1] - 2026-11-03

### Added
- The reader can have a theme of its own: Settings › Appearance, "Its own theme in the reader". The library, Feeds and Settings keep the app's theme; the theme in the reader's Aa sheet then changes the reader's.
- The app's version shows in small text at the bottom of the sidebar.

### Changed
- Discover: Tapas is search only. Its lists don't give the app anything to read; pick Comics or Novels and search.

### Fixed
- Discover: FanFiction.net and FictionPress lists show their stories again when the phone gets their mobile site (it said "no stories were found" for most fandoms and categories).
- Discover: WEBTOON's covers show (it only serves them to a visit from its own site, so the phone downloads each once).
- On a test build, tapping the version in About checks for a newer release instead of opening Test builds.

## [1.52.0] - 2026-11-03

### Added
- Discover, in the sidebar: browse feeds, newsletters and Royal Road stories to follow, by kind (Sites for Royal Road, Feeds, Newsletters), and add one with a tap; swipe to move between the chips. A feed opens Add a feed, a story saves as a collection that gets its new chapters, and a newsletter (one that comes by email) copies your Newsletters address and opens its sign-up page. On the phone, Sites browses Royal Road, AO3, FanFiction.net, FictionPress, Scribble Hub, Wattpad, WEBTOON and Tapas as a grid, by list and genre (or fandom, or tag), page after page, plus hand-picked web serials (Worm, The Wandering Inn and more), saved whole; All shows a few from each, and "Sites" opens them. The search field at the top searches what's shown: the lists as you type, and the story site itself when you press search.
- The web copy can save pages and follow feeds from most sites, through Waypage's own fetch proxy, which stores nothing. The phone app still fetches everything itself.

### Fixed
- Following a site whose page turns the app away (an error 403) still finds its feed, at the usual feed addresses.
- Royal Road saves again on Android. It started asking for a browser check, so Waypage now reads it through its hidden browser instead of failing.
- In a browser on a big screen, Changelog and What's new open inside the Settings window, beside its menu, instead of covering the whole screen.
- GitHub sync and Storage in the Settings window read top to bottom in one column again; they were split into two side by side columns, so the sync steps read out of order.

## [1.51.0] - 2026-11-02

### Added
- Discussions save whole. A Reddit post keeps its picture or text and its
  comment tree, best first; a Hacker News story keeps its link and every
  comment in HN's order; a Stack Overflow question (and Super User, Server
  Fault, Ask Ubuntu and the other Stack Exchange sites) keeps the accepted
  answer and the best others, five in all, with a link to the rest; a
  GitHub issue or pull request keeps every comment. Each comment shows who
  wrote it, its points and date, with replies indented under it.
- A GitHub code file saves as the code itself, and a GitHub repo as its
  README, named after the repo.
- More discussions save whole: a topic on any Discourse forum (the Rust,
  Python, Home Assistant and Obsidian forums and thousands more), a
  Bluesky or Mastodon post with its replies (an author's own thread reads
  as one post), and a Lobsters story with its comments.
- An arXiv link saves the whole paper from its web version, formulas as
  their LaTeX, instead of only the abstract. A paper without one still
  saves its abstract page.
- Settings per clip, per collection and per book. At the top of the Aa
  sheet's Layout and Text, "Applies to" picks Everywhere, This clip (This
  book for a file) or This collection; a change then stays there. Font,
  size, spacing, alignment, margins and Scroll or Pages can differ; the
  theme and Narrate stay the same for all. They're kept on this device,
  like the settings in Settings.

### Changed
- Code blocks in clips have tighter lines.

### Fixed
- PDFs: a pinch zoom landed off the spot under your fingers, further off
  the deeper into the PDF you were (a quarter of a page by page 25). It
  now stays put, also when one finger was already scrolling.
- PDFs: pinch zoom is smoother, above all with Dark PDF pages on, and a
  zoom no longer draws the pages on screen again at the same sharpness.
- A PDF shown as its pages had Narrate, which read only its title. It has
  Auto-scroll in its place, as a comic does; Show as text brings Narrate
  back.
- A clip deleted while a sync was running came straight back when the
  sync finished, so it had to be deleted twice. It now stays deleted,
  and the next sync deletes it on your other devices.

## [1.50.2] - 2026-11-01

### Added
- Narrate: while the voice is still being made (Kokoro at the start or
  after a skip), a ring turns round Pause until it speaks.

### Changed
- Narrate (Kokoro): shorter pauses between paragraphs and sentences; the
  quiet Kokoro leaves around each piece is trimmed.
- More speech engines: a downloaded version has a bin to delete it, in
  place of In use / Use and the Actions section; which one speaks is
  picked in Speech engine.

### Fixed
- Picking another Kokoro version while it read closed the app.
- Picking another speech engine in the reader's Narrate tab emptied the
  tab until the settings were opened again, and in Settings the rows
  jumped while they were drawn again.

## [1.50.1] - 2026-11-01

### Changed
- A clip's sheet: Save as comic is back under More, in place of 1.50.0's
  Read as Article / Comic switch, and a comic has Save as article.
- Narrate (Android): the Speech engine list names each downloaded Kokoro
  version (Kokoro 0.19, Kokoro 1.0, Kokoro 1.1), and picking one switches
  to it.
- Only one drop-down is open at a time: opening another closes it.

### Fixed
- Kokoro 1.1 downloads again; it was turned away as the wrong file.
- "null" no longer shows under Kokoro in More speech engines.
- A drop-down in a short sheet (Narrate's Voice) opens at its button
  instead of far below it, off the screen.

## [1.50.0] - 2026-11-01

### Added
- Narrate (Android): Kokoro voices. More speech engines, under Get
  more voices, has three downloads: Kokoro 0.19 (English,
  11 voices, about 99 MB, fastest), 1.0 (8 languages, 53 voices, about
  350 MB, the best voices) and 1.1 (English and Chinese, 103 voices,
  140 MB). One is in use at a time; they become a speech engine of the
  app's own, picked for English when the first is in. Remove sits under
  Actions. Phones with 64-bit ARM only.

### Changed
- Narrate (Android): the speech engine is picked for each language, so
  an installed Kokoro engine can read English while Hebrew stays with
  the phone's default. An engine picked before stays for every language
  until one is changed.
- Narrate (Android) hands the phone's voice the next paragraph while
  one is read, and Kokoro starts making it right then, so it doesn't
  pause between paragraphs (Android lets a voice get only half a second
  ahead on its own).
- Narrate's Speech engine list names the phone's default engine once,
  not as the default and again on its own.
- Reader: Auto-scroll's button is a play sign pointing down, not the
  download-style arrow.
- A clip's sheet (hold it in the library): Read as Article / Comic in
  place of Save as comic, both ways. A web clip saves again that way; a
  file (not a PDF read from outside) only changes how it's shown.
- A drop-down in a short sheet (Export as) drops up over the screen
  with its whole list, instead of being cut off at the sheet's edge.
- Auto-scroll: a tap on the page pauses it; another tap, or scrolling
  yourself, lets it go on. Holding a finger still holds it as before.
- Preview builds are now Test builds, in the app and on GitHub: the
  labels are test, test-android and test-ios, and the pre-releases
  test-<branch>.
- Test builds: a build being downloaded shows its progress on its row,
  as About's update does (percent, Paused, Install).
- A new version's bar: View opens What's new for it, every version since
  yours with Update on top, so you see the changes before updating. In
  About, tapping the version opens the same, and Update downloads it.

## [1.49.2] - 2026-11-01

### Changed
- Computer and tablet: Settings opens as a window over the library,
  instead of sliding in from the right across the whole window.
- Computer: Search and Settings sit at the top right, beside Downloads,
  instead of in the sidebar.
- Downloads, Sync, Save with options and Settings fade in as they open,
  and fade out as they close. Before, the box was uncovered from the
  button's corner, which looked like a cut-out sliding open.
- Computer: Feeds, Newsletters and Highlights split the room half and
  half between the list and what's open beside it. Drag the line
  between them to change it (or focus it and use the arrow keys;
  double-click puts it back in the middle).

### Added
- Keys 1 to 5 go to Library, Feeds, Newsletters, Highlights and Stats.

## [1.49.1] - 2026-11-01

### Changed
- Preview builds: only a pull request labelled preview gets one
  (preview-android or preview-ios for one platform, sooner). Adding the
  label builds it; taking it off removes it.

### Fixed
- Settings › Reading › Narrate and the reader's Narrate and Auto-scroll
  tabs: the switches showed their storage names and were all on (1.49.0).

## [1.49.0] - 2026-11-01

### Added
- Dark PDF pages: a switch at the bottom of Aa › Layout, shown while a
  PDF's own pages are open (not when it is shown as text). In a dark
  theme the pages are recoloured to the theme (paper becomes its
  background, black text its text colour) instead of staying white.
  Photos and coloured figures turn into negatives. Off by default; Paper
  and the other light themes keep white pages.
- PowerPoint decks: Open a file now takes a .pptx. It asks whether to
  convert it to a PDF; Cancel stops and opens nothing. Convert redraws the
  slides (text, shapes, pictures, tables, theme colours), asks where to save
  the new PDF (on Android the save screen opens in the deck's folder), and
  adds that PDF to Files, read from where it was saved, like any PDF you
  open. Search, Narrate and highlights work on the slides' words. Hidden
  slides are left out. Charts and diagrams without a picture, effects and
  animations are not drawn, and the app says how many it left out. Nothing
  is sent anywhere, and a picture that points outside the file is never
  loaded.
- Manga and comics are spotted when you save them. A page with little text
  and a column of large pictures now saves as a comic (its panels, edge to
  edge) without picking Comic in the new-collection options.
- Save as comic, under More on a clip that was saved as an article: fetches
  the page again as its pictures, in the old copy's place.
- Comics and manga have Auto-scroll where Narrate was: the page moves by
  itself, a finger on it holds it, and lifting lets it go on. The top bar
  stays on while it scrolls, so its button can always stop it. The Aa tab
  shows only Speed (its own, apart from Narrate's), Go on to the next clip
  (the next chapter starts scrolling at the end) and Keep the screen on.
- Preview builds in the browser: Settings › About › Preview builds on
  the web copy opens a pull request's build in place of the release,
  with a "Back to the release" link at the top.

### Fixed
- Settings › About › Preview builds: Check again works (it was always
  greyed out), keeps the list on screen while it looks, and says when
  it last checked. Opening the screen always looks again.
- A branch without an open pull request no longer gets a preview build.

## [1.48.4] - 2026-11-01

### Changed
- Reader: while skimming, a ring on the bar marks where Back takes you.
- Settings › Reading › Layout "Time left in": Section or Whole, one
  choice for clips and books. It was the Count this section button on
  the skim bar.
- Settings › Google Drive: Back up by itself is a row like the other
  picks, its choice at the end, not a drop-down under its name.

## [1.48.3] - 2026-11-01

### Changed
- Settings › Reading › Layout: Brightness is one row, Off / Left /
  Right, in place of a switch and a side.
- Settings › Reading › Text: Alignment sits above Text size, Pinch for
  text size below Hyphenate.
- Settings › Notifications: feeds and newsletter addresses are two
  sections.
- A drop-down menu closes with only a short move back toward its
  button, not the whole way.

### Fixed
- Settings: a section after Reading's Text touched its card.
- Animations off also stops a switch's press stretch, the ? turn and a
  drop-down's pop; they changed in steps before.

## [1.48.2] - 2026-11-01

### Changed
- Settings › Reading: Layout and Text are two sections, like Narrate.
- Settings › Library: Import from another app and Edit clips sit under
  one Actions heading, like Storage's.
- Fewer ? in Settings: Theme, Auto uses, Pictures and motion, Layout,
  Text, Narrate, Library's Layout and Keeping up, Import, Alerts,
  Saving, GitHub sync's This device and Storage's By collection lost
  explanations that only repeated their rows. Your fonts keeps its ?,
  with the file types and where font files can go; This device has a
  line under it.

## [1.48.1] - 2026-10-31

### Changed
- Credits: no ? on its headings; the licence lines say enough.
- Two cards in one Settings section no longer touch (About, Preview builds, Google Drive, GitHub sync).

### Removed
- Settings › Library › Check all collections now: the library itself checks.

## [1.48.0] - 2026-10-31

### Added
- A search box at the top of Settings. A word or two finds a setting
  wherever it sits, by its name, its line, its heading or its
  explanation; a result opens the screen and lights the row up.
- Settings › About › Credits: the open-source code and fonts Waypage is
  built with and their licences, and the services it talks to.
- Settings › About › Preview builds (Android): try a branch before it's
  released. Every branch with an open pull request has a build; Install
  puts it over the Waypage you have and keeps your library, and Back to
  the release puts the released version back. A branch that raised the
  version number needs an uninstall first, and the row says so. On
  iPhone the build's page opens instead.

### Changed
- Settings say less. Every row is a name and at most one short line, and
  the longer explanation sits behind a ? on its section's heading, the
  way the Steam Deck explains a setting only when asked. Saving went from
  two and a half screens to one.
- Lists of options are drop-downs in a row (Images, On mobile data, how
  soon the app locks, where the library is kept, how new posts notify,
  which clips to edit), and Appearance's ten theme rows are a grid of
  swatches, two rows tall. Library's layout is a Scroll/Pages-style
  switch.
- Saving's picture settings are one group: Images, Make full images
  smaller, Load pictures only when tapped and On mobile data. GitHub
  sync's On mobile data sits under What this device syncs.
- Pressing the ? and a switch answer with motion: the ? dips and turns,
  a pressed switch's knob stretches toward where it's going, and a
  drop-down's new choice pops into place.

## [1.47.0] - 2026-10-31

### Added
- Google Drive backs up by itself with Waypage closed, on Android: on
  Wi-Fi, with the battery not low, when it's due. A quiet notification
  shows while it packs and sends; one Android stops part way goes on from
  where Drive got to the next time.
- Google Drive › What goes in › Links only, like GitHub sync: clips that
  can be saved again go in as their addresses, and a restore saves them
  again from their links. Books copied in and newsletter mails still go in
  whole.
- GitHub sync › What this device syncs has switches like Google Drive's:
  Clips (with Clips too or Links only under it), Feeds, Newsletters and
  Reading stats. A part turned off is neither sent nor taken here, and
  stays on GitHub as your other devices left it.
- Back up the library has Pause and Stop while it runs, like Google
  Drive's backups.

### Changed
- Back up by itself is a drop-down.
- Google Drive backups in a browser go up in 8 MB pieces, so Pause and
  Resume (or a dropped connection) go on from the last piece instead of
  starting over, and pack about four times faster (3000 clips: 5.3 s to
  1.3 s), reading clips fifty at a time.
- Storage starts with where your library is kept, then its size by
  collection. Make pictures smaller and Keep only the text of finished
  clips moved down beside the backup buttons, under a heading now
  called Actions.
- Restore or open a file is now just Restore.
- Import moved from Saving to Library.
- About: What's new is now Changelog, and the line under Releases and
  source is gone.
- Time at the end of a clip moved from Text to Layout, in Settings and
  in the reader's settings.

### Removed
- Storage's Biggest clips list: By collection already shows every clip,
  biggest first.

## [1.46.0] - 2026-10-31

### Changed
- Google Drive backups leave out files read from outside and watched
  folders, like GitHub sync: they stay where they are. An older backup's
  outside files are skipped on restore instead of coming back as text
  clips. The same goes for Back up the library.
- Google Drive's What goes in: a file copied in is a clip, so the Files
  switch is gone and Clips takes them; Newsletters has its own switch
  (your addresses); every switch says what it actually puts in.
- GitHub sync has a What syncs list: clips, feeds, newsletters and
  reading stats, each with what goes, and what doesn't
  (files read from outside, watched folders, settings).
- Google Drive backs up by itself as often as you pick: every day,
  every 3 days, every week (still the default), every 2 weeks or every
  month, or only when you ask. With backups more often than weekly, Drive
  also keeps one from a week before the newest three.

### Fixed
- Restoring a backup with GitHub sync on no longer loses what it brought
  back: a clip or feed deleted since the backup was made was deleted
  again by the next sync. The restore now wins over the older deletion,
  on every synced device.

## [1.45.11] - 2026-10-31

### Changed
- Nothing to see: the app's main script is split into smaller files by
  area (reading look, cards, Downloads, search, drawing the library,
  saving jobs), so people working on different parts don't trip over each
  other. No build step, same files loaded in the same order.

## [1.45.10] - 2026-10-31

### Changed
- Backing up is much faster on the phone: the app packs the backup
  itself instead of passing every picture and book through the page.
  Text in a backup is now compressed too, so it's smaller to send.

## [1.45.9] - 2026-10-31

### Fixed
- Google Drive: connecting again after Disconnect on the phone said
  "Connect Google Drive again" and stopped. The phone kept the old
  sign-in Disconnect had cancelled; it's now dropped, so Google asks
  again. Also a privacy policy and terms page for Google's sign-in screen.

## [1.45.8] - 2026-10-31

### Fixed
- Files copied into a clip no longer say they were a PDF (or EPUB,
  Text...): no file kind on the card, its picture, the reader's top or
  the clip's own first and last lines. A clip added as a copy before now
  is shown the same way. Files read from where they are keep their marks.
- PDFs with Hebrew or Arabic and English together: a line's words come
  out in the right order (the pieces of a right-to-left line were read
  backwards), each paragraph reads in its own direction, and
  right-aligned paragraphs no longer break at every line. A PDF added
  before this needs adding again to get its text fixed.

## [1.45.7] - 2026-10-30

### Removed
- Sidebar on a computer: the "Add a feed" link. Add a feed from the
  Feeds place (type or paste its address in the bar at the bottom).

## [1.45.6] - 2026-10-30

### Changed
- Feeds and Newsletters: a sideways swipe moves only the posts. The
  feed chips at the top stay still.

## [1.45.5] - 2026-10-30

### Added
- Feeds and Newsletters: swipe sideways to go to the next or previous
  feed or address, All first. The list follows your finger.

### Changed
- Sidebar: the fold arrow sits inside its row (Library, Feeds,
  Newsletters), in the same highlight. Library no longer shows the
  number of clips.

### Fixed
- Opening the sidebar on a phone no longer hides the bar along the
  bottom in Library, Feeds and Newsletters. The page slid right under
  the sidebar and got wider than the screen, so the phone grew its view
  to fit and the bar went below the edge.

## [1.45.4] - 2026-10-30

### Fixed
- The thin line along the bottom of the reader stays put while the bar
  slides away and back. Since 1.45.2 the row slid over it, so it went
  missing and popped back.
- No more thin flicker at the edges while things slide in: the reader's
  bars, the skim, sheets, the sidebar, and screens coming in from the
  side. Their springs stopped a pixel or two past where they rest,
  showing what was behind for a moment. They now stop exactly in place.

## [1.45.3] - 2026-10-30

### Fixed
- The grown bottom bar no longer shows the percent twice; it's on the
  row under it.
- No more thin gap flashing between the skim and the row while the bar
  grows.
- One bar while it's grown: the thin line along the bottom steps aside
  for the skim's slider.

### Changed
- Back to where you were glides there in Scroll, instead of jumping.

## [1.45.2] - 2026-10-30

### Changed
- Skim is part of the bottom bar again: a tap on the bottom row grows
  the bar upward with the chapter, the slider and the chapter buttons,
  in place of a separate card over the text.
- Back to where you were rides above the bottom bar, so the bar (grown
  or not) never covers it.
- Skim works while Narrate is on: tap the row beside the player. When
  you let go, or tap Back, the voice goes on from the line across the
  middle of the screen.
- While the skim is up, a message shows at the top instead of over it.

## [1.45.1] - 2026-10-30

### Changed
- Skim has a bar of its own. Dragging along the bottom row sat right on
  the phone's own swipe for switching apps, so with the bars up a tap on
  the bottom row now raises a skim bar well above it: the chapter and
  the page or percent, a big slider with a notch at each chapter, and
  buttons for the chapter before and after. The switch between minutes
  left in the chapter and in the whole book is on it too. Tap the row
  again, or the text, to put it away. Your place still waits until you
  read on, and Back to where you were still comes up.

## [1.45.0] - 2026-10-29

Ideas from KOReader.

### Added
- Skim: with the bars up, drag a finger along the bottom row (or the
  line under it) to go anywhere in a clip or book. A label over your
  finger names the chapter and the page or percent, and the line has a
  notch where each chapter starts. Let go and "Back to where you were"
  takes you back. Your reading place doesn't move, here or on your other
  devices, until you read on from where you skimmed to.
- Back to where you were also comes up after jumping from Contents or
  to a highlight.
- Minutes left in this chapter: a book's bottom line counts down to the
  end of the chapter you're in, at your own reading pace. Tap the line
  to switch between the chapter and the whole book (or, in a clip with
  sections, the section and the whole clip).
- Text weight in the text settings, for thin fonts on a dark theme or a
  dim screen. Headings and bold move with it. Fonts that come only as
  regular and bold go in one step.
- Hyphenate, a switch in the text settings, on by default: long words
  break at the end of a line in any alignment, not only Justified.
- Dictionaries: add a StarDict dictionary in Settings › Reading (its
  .ifo, .idx and .dict files, or a .zip or .tar.gz of them), then select
  a word and tap Look up. It works offline and sends nothing anywhere.
  It finds "children" under "child", "went" under "go", and Hebrew
  words with a prefix like ו or ה. When none has the word, Translate is
  one tap away.
- Import from Wallabag: its JSON or CSV export, beside Pocket,
  Instapaper, Omnivore and Raindrop.

## [1.44.0] - 2026-10-29

### Added
- Newsletters in the sidebar folds like Library and Feeds, and lists the
  three addresses with the latest emails, each with how many are unread.
  Tap one to see only its emails.

### Changed
- The sidebar's places sit evenly, as close together as Feeds and
  Newsletters, with no wider gaps between them. The indent and the fold
  arrows show what belongs under Library and Feeds.

## [1.43.2] - 2026-10-29

### Changed
- The sidebar's Reading place is now called Stats (G then S on a
  keyboard; G then R still works).
- The sidebar has no lines between its sections any more, just space,
  and Stats sits apart from Highlights.
- Favourites, Collections, Clips, Files and the feeds under Library and
  Feeds are set in a little, so they read as part of the section above.

### Added
- A small arrow beside Library and Feeds in the sidebar folds their
  items away and back, sliding. Each stays as you left it on this device.

## [1.43.1] - 2026-10-28

### Changed
- Newsletters looks like Feeds and the library: a new address is named
  and made from the field at the bottom, an address's settings open by
  holding its chip (even when it's the only one), and Copy address sits
  on the line over the emails, beside the address, in place of New
  address and Settings.

## [1.43.0] - 2026-10-27

### Added
- Newsletters, a place of its own under Feeds in the sidebar. Make an
  email address for newsletters in it (from Kill the Newsletter, a free
  service), copy it, and sign up to newsletters with it. Each email
  arrives in Newsletters and is saved as a clip into a collection named
  after the address, titled by its subject, so it reads offline and
  syncs. Unread emails have a dot; a "please confirm" email has a
  Confirm button that opens its link in the browser and is never saved.
- Several addresses, one per newsletter or per group, each a chip.
  An address's Settings has Copy address, whether new emails save
  themselves, and Delete the address, which makes its emails bounce.
- On a computer the browser can't reach the addresses: Newsletters shows
  the emails your phone saved, through sync, and a new address can be
  made on Kill the Newsletter's page and its feed link pasted in.
- G then N goes to Newsletters.

### Changed
- Newsletter addresses aren't in Feeds, the Feeds widget or the OPML
  export (their links are their keys).

## [1.42.1] - 2026-10-27

### Changed
- Translate this clip has its own button in the reader's top bar, beside
  Highlights, instead of a row in ⋯. L opens it with a keyboard.
- On a phone the Contents button is the list icon again; the name of the
  section being read got cut off there. A computer still shows the name.
- A translation's Show is a choice of Off, Under the text, or Instead of
  the text, which shows only the translation where there is one.

## [1.42.0] - 2026-10-27

### Added
- Highlights in five colours: yellow, green, blue, pink and purple. The
  dot beside Highlight on the selection bar opens them; a new highlight
  takes the colour you used last. A highlight's colour changes in its
  sheet, and Highlights and a clip's list show one colour at a time
  when you use more than one.
- Kindle books without DRM (MOBI, AZW and AZW3) and FB2 books (also
  zipped, .fb2.zip) open like EPUBs, with their contents, links,
  pictures and cover. A Kindle book with DRM says it can't be opened.
- Translate this clip, in a clip's ⋯: the whole clip in another
  language, each paragraph's translation under it. It's done on the
  device, so the words aren't sent anywhere: in the Android app by
  Google's ML Kit (it downloads a language once, about 30 MB), and in
  Chrome on a computer by the browser's own translator. A long book
  can be stopped and finished later. The translation stays on this
  device and isn't narrated.
- Allow mixing, in Narrate's settings: music or a podcast in another
  app keeps playing under the voice instead of pausing.

### Changed
- Read aloud is now called Narrate.
- Highlights in lists show in their own colour, as they do in the text.

## [1.41.0] - 2026-10-22

### Added
- Clips' minutes and minutes left go by your own reading pace. Waypage
  measures the words you read by eye (not read aloud) against the time
  they take, over the last 30 days and across your synced devices, and
  shows it at the bottom of the Reading place. Until it has seen about
  2,000 words, it uses the usual 230 words a minute.

### Changed
- Time read stops counting sooner when you stop scrolling: after half
  again the time the words on screen should take you, between 20 s and
  90 s, instead of a flat two minutes.

## [1.40.1] - 2026-10-22

### Fixed
- Read from here starts at the word you picked. Before, it could start a
  few paragraphs further on (with Skip headers and footers on, the
  paragraph was counted against a list that still had the title and
  captions in it), and on a Wikipedia paragraph a few words off (the
  citation marks were counted).
- The play button reads from the sentence on the middle of the screen,
  where your place is kept, or from the top when you're at the top. It
  used to start at the paragraph under the top edge, often well above
  where you were, and pressed just after opening, before the clip was
  back at its place, from the start.
- Continue reading from the widget or the app icon's shortcut goes where
  the library's Continue reading goes: with a chapter just finished, the
  next one, not an older clip you hadn't finished. With a clip open, it
  stays in that clip.
- A collection widget's Continue (and its read aloud) opens the
  collection's next clip as it is when tapped, not as it was when the
  widget was last drawn; widgets are also redrawn at once when you leave
  the app.

## [1.40.0] - 2026-10-21

### Added
- Settings › Sync › On mobile data has a third choice, "Places and
  reading time only". On mobile data, where you are in each clip, what
  you finished and your reading time keep syncing; new clips, their text,
  deletions, tags and collections wait for Wi-Fi, and go in the full sync
  as soon as you're on it.

## [1.39.1] - 2026-10-21

### Fixed
- Where you got to in a clip, and whether it's finished, now comes over
  in sync even when the other device has a different version of it (saved
  again or changed in Edit clips there, with its text not on GitHub, or
  its text not coming down this time). Before, such a clip kept its old
  place here, so Continue reading and a collection's chapters fell
  behind on the web copy.

### Changed
- The Highlights row in the sidebar no longer shows a count.

## [1.39.0] - 2026-10-21

### Added
- Reading, a place in the sidebar under Highlights: this week, month or
  year as a bar a day (a month in a year), reading and read aloud in two
  shades, with the time, words, clips finished, opened and saved under
  it, days in a row, and the clips you spent most time on. The arrows
  step back to earlier weeks.
- Your time at the very end of each clip: how long you've spent on it,
  how long it was read aloud, about how many words, and when you
  finished it. Off in Settings › Reading or the reader's settings.
- Three Android widgets: Reading this week with its bars, Reading today
  and Days in a row. A tap opens Reading.
- Reading stats sync: each device keeps its own count and GitHub sync
  adds them up, and backups carry them.

## [1.38.0] - 2026-10-21

### Added
- Save linked pages, in a clip's ⋯ menu: the pages it links to, each
  once, to pick and save for reading offline too. Filter by words, or
  by the clip's own site and other sites; already saved ones show as
  saved. They can go into a collection named after the clip.
- Update from the site, in a clip's ⋯ menu: the page fetched again
  for whatever changed, in the old copy's place. Tags, collection and
  highlights stay, and the reading place stays on its paragraph when
  it's still there. It says when nothing changed.
- App lock, in Settings: a passcode to open Waypage, and on Android
  fingerprint or face on top of it. Locks right away or after 1, 5 or
  15 minutes away. Five wrong tries make it wait, longer each time. A
  forgotten passcode can only be erased with everything else on this
  device; GitHub sync or a Drive backup brings the clips back. On
  Android 13 and later the recent apps show a blank card while it's on.
- Reading stats are kept from now on, on this device only and not shown
  yet: time reading, words read, time read aloud, and clips opened,
  finished and saved, by day and by clip.

## [1.37.1] - 2026-10-18

### Fixed
- The percent stays on the right while reading aloud; the moon no longer
  hides it on a phone. The bar's sides are a little tighter there to fit
  both.

## [1.37.0] - 2026-10-18

### Changed
- The top bar names the section you're reading, and tapping it opens
  Contents. It takes the place of the Contents button.
- The line along the bottom shows the minutes left on the left, with the
  page (4/20) above them in Pages, and how far through as a percent on
  the right.
- The line over a clip's title says where it's from and when it was
  saved, no longer how long it is: the bottom line says that.

## [1.36.2] - 2026-10-18

### Fixed
- The moon no longer pushes back, play and next off centre: it sits to
  their right. On a phone the "min left" line makes room for it while
  reading aloud.

## [1.36.1] - 2026-10-17

### Fixed
- Reading on while a sync ran could pull the text back up when the sync
  finished: it put the clip back to the place it had when the sync
  started. Now a place you read on to while syncing is kept, and sent
  next time.
- An open clip moves to a place another device brought in only just
  after you open it, before you've scrolled, never while you're reading.

## [1.36.0] - 2026-10-17

### Changed
- The sleep timer moved out of Aa onto the read-aloud player, as a moon
  next to the next-paragraph button. Each tap is the next choice (15,
  30, 45 minutes, an hour, end of this clip, off), and it shows the
  minutes left.
- On Android, the read-aloud notification and lock screen have Sleep
  15 min: 15 minutes from now, or 15 more on a timer already running.

## [1.35.1] - 2026-10-17

### Changed
- "Volume buttons turn pages" shows in Aa › Layout only when Show as is
  Pages, since in Scroll there are no pages to turn.

## [1.35.0] - 2026-10-17

### Changed
- Big PDFs read from where they are (over 32 MB) open without the whole
  file being loaded into memory: Waypage reads only the parts of the
  file the pages on screen need. A 100 MB PDF opened in about a quarter
  of a second, reading 1.5 MB of it.

## [1.34.0] - 2026-10-17

### Added
- Send to Waypage, for a computer: Settings › Saving › Save from your
  browser has a button to drag to the bookmarks bar. On any page, click
  it: the web copy opens, shows the page's title, and saves it as your
  browser shows it (signed in, after its scripts ran) when you press
  Save this page. It then syncs to the phone like any clip. Nothing goes
  through a server. A few sites keep other windows out; Waypage says so,
  and those save on the phone.

## [1.33.0] - 2026-10-17

### Added
- Your own fonts: Settings › Reading › Your fonts › Add a font takes a
  .ttf, .otf, .woff or .woff2 file, and it shows under Font with the
  others (it becomes your reading font when you add it). With the
  library in Documents/Waypage or a folder you picked, font files put
  in its fonts folder show up too. A font stays on the device it was
  added on.
- More read-aloud voices on Android: when the phone has more than one
  speech engine (Google's, Samsung's, RHVoice, Piper voices through
  Sherpa…), Read aloud has a Speech engine menu above Voice, each engine
  keeping its own voice for each language. "Get more voices" opens the
  engine's own page for downloading voices.

## [1.32.0] - 2026-10-17

### Added
- A sleep timer for Read aloud, in Aa while it reads: pause after 15,
  30 or 45 minutes or an hour, or stop at the end of this clip. On
  Android it keeps time with the app put away or the screen locked; Play
  goes on from where it paused.
- Volume buttons turn pages (Android): in Aa, Layout, with Pages on,
  volume down turns to the next page and volume up goes back. Off by
  default, and the buttons are the volume again while reading aloud.
  On a computer the arrow keys, Page Up and Page Down already do this.
- Dim pictures in dark themes, in Settings › Appearance and on by
  default: in Night, Black, Dusk and Solarized Dark a clip's pictures
  are toned down so a white diagram doesn't glare. Tap one to see it in
  full. Comics and PDF pages stay as they are.
- Before you go offline, at the top of Settings › Saving (and from an
  empty Downloads): Get ready saves missing pictures, saves that failed,
  new chapters of the collections that follow a series and new posts of
  feeds that save themselves, then lists the clips that still aren't
  fully ready, each a tap away.
- Feeds in and out as OPML, the file every RSS reader uses: open one
  from Settings › Saving › Import (or Storage) to follow its feeds, their posts
  shown in Feeds rather than saved; Storage › Backup has "Save the feeds
  you follow (OPML)".

## [1.31.0] - 2026-10-17

### Added
- Delete a Google Drive backup: each backup in the Restore list has a
  bin beside it. It asks first, and the backup is gone from Drive for
  good.

### Changed
- Where you are in a clip is now the paragraph on a line across the
  middle of the screen, where you're reading, not the top edge. Places
  kept from before still open where they were.

### Fixed
- Leaving a clip right after scrolling (Back, the home button, a widget,
  Read next) could keep the place from before that scroll.
- Tapping a widget for the clip already open closed it and opened it
  again at an older place. It now stays where you are.
- Sync could send an older place over a newer one: just opening a clip
  on one device counted as reading it there, so its old place beat the
  place you'd read to on another. The place now has a time of its own,
  set only when you scroll.
- A clip opened before sync brought a newer place from another device
  now moves there, as long as you haven't scrolled yet.
- A long book left past 97% opened at the start again; now only one left
  on its last screen does. The place in a long book is also checked once
  more after it opens, as the text around it settles.
- This changelog had a merge left in it under 1.30.1.

## [1.30.1] - 2026-10-16

### Added
- A device that set up GitHub sync before 1.29.1 shows "Make a safer
  token" at the top of Settings › GitHub sync: make a token for
  waypage-data only, paste it in, and delete the old one, without
  turning sync off.
- Settings › Saving › Load pictures only when tapped. Full-size and
  linked pictures come from their sites, which can see when you read a
  clip; with this on, a clip opened online loads nothing from the web
  until you tap a picture. Previews saved on the phone always show.

## [1.30.0] - 2026-10-16

### Added
- Settings › Notifications. Turn notifications off altogether, or pick
  how new feed posts arrive: each post on its own, showing its title and
  the start of what it says, grouped by feed and with a Save button; or
  all together in one notification, as before. Each feed can be kept
  quiet, there or in the feed's own menu, and Sound and more opens the
  phone's own settings for Waypage.
- Tapping a feed's notification opens that feed in Feeds.

## [1.29.1] - 2026-10-16

### Changed
- Setting up GitHub sync now makes the private waypage-data repo first,
  then a token for that repo only. The old steps asked for a token that
  could reach and change every repo on your account. If you set up sync
  before this version, make a new token for waypage-data only and
  connect again with it, then delete the old one on GitHub.
- Sync checks once a day that waypage-data is still private, and stops
  with a note if it was made public.
- Report a problem says that an issue on GitHub is public, and cuts
  anything that looks like a GitHub or Google token out of its notes.

### Fixed
- A clip's "Open the original" only opens web and mail addresses, so an
  odd address in an imported backup can't run anything in the app.
- An imported email drops the invisible tracking pictures senders put in
  to learn when and where a message was opened.
- Google Drive's sign-in check uses a properly random code.
- The app builds no longer leave GitHub's access token where the build
  tools could read it, and the icon tool is pinned to one version.

## [1.29.0] - 2026-10-16

### Changed
- Long books and PDFs open in a fraction of the time. A clip past about
  150,000 characters lays out only the chapters on or near the screen
  and keeps the rest at a guessed height until you reach them, so a
  400-chapter book that took 13 to 23 seconds to show its text on a
  slow phone now takes about 3. Pages layout still lays out the whole
  book, as its columns need it.
- A book or comic read from its file no longer reads every picture out
  of the file before it opens: pictures are read as you come near them
  and let go again far behind you, so a big comic no longer sits whole
  in memory. Their slots take the picture's size from the file when
  it's added, so the page doesn't jump as they arrive.
- A PDF read from its file shows as soon as its first page is drawn,
  not after a screen and a half of pages.
- The clip's text is read through the app's own file server, like the
  library since 1.28.3, instead of a 3 MB string over the bridge.
- A long clip's pictures load as they're reached (loading="lazy"),
  except in Pages.

## [1.28.4] - 2026-10-15

### Fixed
- With a big library, searching redrew every card already scrolled to
  on each letter, and so did a filter, a sort or coming back to the
  library. Each of those now starts again from the first screen and
  draws the rest as you scroll.
- Highlights drew every highlight at once, which took seconds with
  thousands. It shows a screen of clips and the rest as you scroll.
- Going back to the library from Highlights measured hundreds of cards
  for no reason.
- Cards now come sixty at a time as you scroll, in shorter steps, so
  scrolling a long library stays smooth.

## [1.28.3] - 2026-10-15

### Fixed
- A big library (thousands of clips) kept the phone busy for seconds
  after the app opened, drawing every card, so taps in that time hung.
  Now the first screen is drawn and the rest follow as you scroll down.
- On a phone the library's index is read from the app's own address
  instead of through the plugin bridge, which copied the text twice more
  on the way.

### Changed
- The "Opened in …" timing line moved from About to Report a problem.

## [1.28.2] - 2026-10-15

### Fixed
- A big library made the app stall for a moment each time a screen,
  sheet or the sidebar opened or closed, so a tap right then seemed to
  do nothing. The library underneath is no longer made inert, which
  restyled every card; it's covered instead, which costs nothing.
- The first Back after opening the app redrew the whole library for no
  reason.
- Files that were already in a watched folder when you picked a
  collection for it now move into that collection the next time
  Waypage looks in the folder, even if they didn't move when you picked
  it. A file you moved by hand since then stays where you put it.

## [1.28.1] - 2026-10-14

### Fixed
- Picking a collection for a watched folder now moves the files already
  added from it, not only new ones. Before, a new collection had no
  files in it, so it didn't show. Picking "Its subfolders" puts them
  back into collections named after their folders.

## [1.28.0] - 2026-10-14

### Added
- A Sync screen. The sync button at the top of the library opens it,
  like Downloads: GitHub sync with its progress, Sync now and Pause, and
  Google Drive with Back up now and its progress, Pause and Stop. The
  button is there when either is on.
- Watched folders: under each folder, pick the collection its new files
  go into. "Its subfolders" keeps the old way, a collection named after
  the folder each file is in.
- PDFs added before 1.27.2 that are read from where they are get their
  bookmarks as Contents when opened.

### Changed
- A backup going up to Google Drive is on the Sync screen, not in
  Downloads. A restore, which comes down, stays in Downloads.

### Fixed
- The Downloads button on the "Downloading Waypage" message did nothing
  when the update was started from Settings: Downloads opened behind
  Settings.

## [1.27.2] - 2026-10-14

### Added
- Books now show their own Contents. Waypage reads the table of
  contents an EPUB comes with, and a PDF's bookmarks, so a book whose
  chapter titles aren't styled as headings still gets a Contents
  button. Books you already have get it the next time you open them.
- Show in folder (Android): hold a file you read from outside and tap
  Folder to see where it sits in the phone's Files app.

## [1.27.1] - 2026-10-14

### Changed
- Connecting Google Drive no longer starts a backup by itself. The
  first weekly backup comes a week after you connect.
- A Google Drive backup can be paused, resumed and stopped, from
  Settings › Google Drive or from its card in Downloads. In the app, a
  paused backup goes on from where it got to. A restore can be stopped
  while it's coming down.
- Settings: Sync is now GitHub sync. Edit clips and watched folders
  are now inside Library.

### Fixed
- A watched folder in Google Drive showed a long code instead of its
  name. It now shows the folder's name, including a folder already
  added.

## [1.27.0] - 2026-10-14

### Added
- Backups in Google Drive, in Settings › Google Drive, beside GitHub
  sync. Connect your Google account once, then Back up now or let it
  back up every week on Wi-Fi. Drive keeps the last three backups, in a
  Waypage folder. Pick what goes in: clips, files (books, PDFs and
  comics), and the feeds you follow. Any of the three restores on
  another phone or in a browser, keeping whichever copy of a clip was
  saved last. Waypage can see only the backups it makes. On Android and
  the web copy; iOS comes with the iOS release.

### Changed
- The read-aloud picture-in-picture window shows only the words being
  read. The collection and clip name come back when you make the
  window bigger.

## [1.26.4] - 2026-10-14

### Fixed
- Opening a clip no longer flashes a white, unstyled page for a frame.
  The page stays out of sight until its theme is on and it's back where
  it was left.
- Continue reading stays on a collection's next chapter after you open
  it from there and go back without reading far. It used to jump to a
  clip from somewhere else.

## [1.26.3] - 2026-10-14

### Fixed
- Reading aloud on to the next chapter (Read next, or going on by
  itself) no longer flashes the read-aloud card for a moment, as if
  another chapter were being read than the one on screen.

## [1.26.2] - 2026-10-14

### Fixed
- The read-aloud card no longer pops into view as it leaves the
  reader. It opens out from the player's play button as it moves, and
  folds back into that button when the clip is opened again.

## [1.26.1] - 2026-10-14

### Fixed
- The collection widget's Continue stays on one line, its type
  shrinking to fit instead of wrapping (Android 8+).
- The widget's read aloud starts where the clip was left. It started at
  the top, because it began before the page had gone back to its place.

### Changed
- The read-aloud card comes out of the reader's player as the clip
  closes, and goes back into it when the clip being read opens.

## [1.26.0] - 2026-10-14

### Changed
- Read aloud with a car, earbuds or any Bluetooth player (Android):
  their previous and next go a paragraph back or on, as the app's own
  buttons do, and pause and play follow them. They show the clip's
  name, its collection, and which clip of the collection it is.
- The reading now counts as this app playing, so those buttons reach it
  rather than the last music app, and a Bluetooth link no longer drops
  between paragraphs and cuts their first words.

## [1.25.0] - 2026-10-14

### Added
- Read aloud in a small window outside the app (Android 12 and later):
  going home while it reads leaves a window you can move, with the
  clip's name, the paragraph being read, and previous, pause and next.
  "Small window outside the app" in Read aloud turns it off, leaving
  it in the app only.
- "Keep reading when you leave the clip" in Read aloud, on by default.
  Off, reading aloud stops when you go back to the library or open
  another clip yourself; going on to the next clip by itself still
  works.
- The collection widget has a read aloud button beside a narrower
  Continue: it opens the next clip and starts reading it aloud from
  where you left it.

### Fixed
- The read aloud buttons on the reader's bottom bar sit in its middle,
  with even room above and below, instead of against its top edge.

## [1.24.1] - 2026-10-13

### Changed
- Sync brings in where you got to first: as soon as it has read the
  library on GitHub, the clips you already have take their places,
  finished marks and Continue reading from your other devices. Sending
  and bringing in clips' text comes after, so a big sync no longer holds
  your place back until it's done.

## [1.24.0] - 2026-10-13

### Added
- Read aloud has "Keep the screen on" (in Aa and Settings › Reading ›
  Read aloud): while the voice is speaking the screen doesn't dim or
  lock, so you can follow along. Paused or finished, it dims as usual.
  Off by default.

## [1.23.1] - 2026-10-12

### Fixed
- A picked collection in Shelf and Grid has its ring around the name,
  count and progress bar, clear of them, instead of running through
  them. A picked clip row in Shelf and One list gets its accent line
  again (that rule never matched).
- The collection button in the reader opens its list like Contents does;
  the whole page no longer drops in from the top first.
- Previous (and an earlier clip picked from the collection list) turns
  back: the page before comes in from the top, or from the left in
  Pages.

## [1.23.0] - 2026-10-12

### Fixed
- Read aloud with Go on to the next clip goes on with the app put away
  or another app open (Android): the next clip, when it's saved, is
  handed to the phone's reader before the end, instead of waiting for
  the app to be looked at. The reader turns to it when you're back.

### Added
- A clip in a collection, or with a site's previous page, has Previous
  at the top, like Next at the end.
- A collection button beside Contents in the reader lists the
  collection's clips, the open one marked, to jump to any of them.
- An app update downloads in Downloads (Android), with its progress,
  Pause and Resume; it goes on with the app put away, a paused one picks
  up where it stopped, and the installer opens when you're back.

## [1.22.0] - 2026-10-12

### Added
- Settings › Edit clips: find words in many clips at once and remove
  them, or replace them, in the clips' text or their titles. Pick all
  clips, some collections, or clips picked in the library (the selection
  bar has Edit). `*` stands for any words in a paragraph, so `~~*~~`
  removes two pairs of tildes and everything between them; Match case
  and Regular expression are switches. Find shows how many and a few
  examples before anything changes, and Undo puts the last change back.
- Edited text syncs to your other devices like a clip saved again.

## [1.21.1] - 2026-10-12

### Changed
- Feeds has no Select button any more: hold a post to start picking
  posts, as holding a clip does in the library. A right-click does the
  same with a mouse.

## [1.21.0] - 2026-10-11

### Fixed
- Sync sends what changed when you leave the app, even straight after
  reading: before, a place read just now often wasn't sent until the
  next time the app was open.
- A reading place no longer goes back after a restart or a sync. The
  library on disk is written in order, and when two places differ the
  one read later wins, so an older copy can't be sent everywhere.
- Continue reading counts a clip only once it has been open for a few
  seconds, and Back never reopens a clip from before the app restarted,
  which could quietly make another clip the one to continue.

### Added
- About shows how long the app took to open (scripts, library, first
  screen), and a problem report includes the last few starts.

## [1.20.0] - 2026-10-11

### Added
- Feeds has Select: pick several posts, then Open sends them all to the
  browser and Save saves them all.

### Changed
- A feed in the sidebar no longer shows a count beside it.

### Fixed
- Library in the sidebar goes back to the library from inside
  Collections, Clips, a collection or the favourites.
- Alignment reaches every block of text, not only paragraphs marked as
  such: many pages and books build theirs from divs, which kept their
  own alignment. Code, tables and pictures keep theirs.

## [1.19.0] - 2026-10-11

### Added
- Alignment under Text in the reader's settings: Original (whatever the
  clip or book came with), Left, Justified, Centered or Right.
- Spacing under Text: lines, letters, words and paragraphs, each with its
  own slider. Reset text puts them back too.

### Changed
- Moving the library to another place (Settings, Storage) copies the
  files natively on Android, at the phone's disk speed, instead of one at
  a time through the app's JavaScript. iOS still moves them the old way.

## [1.18.0] - 2026-10-10

### Added
- Big pictures are made smaller as they're saved: full images and comics
  are kept at most 1600 px wide and saved again as WebP (or JPEG), only
  when that's smaller. Scans and big pages usually end up about a
  quarter of the size and stay sharp on a phone. Settings, Saving, Big
  pictures turns it off.
- Settings, Storage, Make pictures smaller does the same for clips you'd
  already saved with full pictures, and says how much room it made.

## [1.17.0] - 2026-10-10

### Fixed
- Comics and manga on sites that swap their pictures in as you scroll
  saved only the first few. When a comic page still has blank pictures,
  Waypage now opens it in its hidden browser, scrolls to the end so the
  site loads every picture, and saves those. The site's scripts are
  never saved. In the app only, on Android and iPhone.

## [1.16.1] - 2026-10-10

### Changed
- The brightness slider lifts to move after half a second's hold, not a
  whole second.

### Fixed
- WEBTOON episodes still saved only their first few panels: they're now
  read from WEBTOON's desktop page, which lists every panel, whichever
  address was shared. Save an episode again to get the rest.

## [1.16.0] - 2026-10-10

### Added
- Pinch a clip's text to make it bigger or smaller, keeping your place
  under your fingers. Pictures and PDF pages still zoom as before. A
  switch for it is under Text in the Aa sheet and Settings, Reading.
- The brightness slider can sit on the right: hold it for half a second, then
  swipe it across (and back the same way). The swipe along the edge
  moves with it, and Settings, Reading has Left and Right for it too.
- A book or a PDF opens to a spinner, and shows its text once it's laid
  out, instead of half-styled text first.

### Changed
- A favourite's star sits on the corner of its picture, for collections,
  clips and files, instead of beside the name. Collections with a cover
  no longer carry the small book icon.

### Fixed
- WEBTOON episodes shared from the phone's browser (m.webtoons.com)
  saved only the first few panels; they now save every panel.

## [1.15.0] - 2026-10-10

### Added
- A page that's gone (not found, or the site refuses) can be saved from
  the Internet Archive's newest copy: tap Archived copy on the failed
  save. The clip keeps the page's own address, and says which day the
  copy is from.
- A clip's ⋯, More: Use the archived copy, for a page that changed or
  went away since you saved it. It takes the old copy's place, with its
  tags, collection and highlights.

### Changed
- A big library's first sync sends up to 50 clips at once instead of one
  at a time, and a sync cut off part way still picks up after the last
  batch that went.
- The sidebar has no line between your favourites and Collections, Clips
  and Files.

## [1.14.0] - 2026-10-10

### Added
- Find in this clip: ⋯, Find in this clip (or Ctrl F, or /) marks every
  match on the page, counts them, and steps through them with the arrows
  or Enter.
- A tap on a footnote mark, like a Wikipedia [1], opens the note in a
  small sheet over the page, with its links and a way to go to it.
- A tap on a link inside the page jumps there and leaves a "Back to where
  you were" button. A link to another site asks first: open the saved
  clip, save it for later, open it in the browser, or copy it. Saved for
  later with no connection, it saves when you're back online.
- Brightness Auto: in the brightness swipe, back to the phone's own
  level without turning the swipe off.
- The sidebar shows your favourite collections and clips under Library,
  then Collections, Clips and Files, each opening that part of the
  library.
- App icon shortcuts: a long press on the icon offers Continue reading,
  Search, and Save the copied link.
- Settings, Storage: Save all highlights, every highlight and its note
  in one Markdown file, clip by clip.

### Changed
- The sidebar no longer lists the three collections used last; it lists
  favourites instead.

## [1.13.0] - 2026-10-09

### Added
- A sync button in the bar, beside Downloads, while sync is on. A ring
  shows a sync running, a dot shows it went wrong, and it's dimmed while
  paused or waiting for Wi-Fi. Tap it for Settings, Sync.

### Fixed
- A sync cut off part way, by closing or updating the app, no longer
  starts again from the first clip: clips already sent stay sent, and
  clips already brought in stay in.
- A sync cut off while bringing clips in could take them for clips you
  deleted, and delete them on every device at the next sync. They now
  wait their turn instead.
- Pictures still to come for synced clips are fetched after the app is
  closed and opened again, instead of forgotten.

### Changed
- Sync brings clips in four at a time and puts them in the library as
  they arrive, rather than all at the end.

## [1.12.1] - 2026-10-09

### Fixed
- The voice menu under Read aloud in Settings opened cut off; it shows
  whole now.
- Settings no longer says "Reads while this clip is open" when no clip
  is open.

### Changed
- Opening a clip or collection from the library no longer grows the
  card into the page. The page settles in from slightly small over the
  card you tapped, and Back sends it back the same way. It moves only
  what the phone's graphics chip can move on its own, so it should not
  stutter.

## [1.12.0] - 2026-10-09

### Added
- An Animations switch in Settings, Appearance. Off, screens, menus and
  pages change at once with nothing moving, for a slower phone or if you
  would rather things just change.
- Read aloud's voice, speed and switches are in Settings, Reading, as
  well as in the reader's Aa sheet.

### Changed
- Settings are sorted by what you came to change: Appearance (theme and
  animations), Reading (type, page, brightness swipe, read aloud) and
  Library (layout, Continue reading, new chapters); then Saving, Sync
  and Storage; then About and Report a problem.
- Saving now holds everything that brings clips in, including watched
  folders (the Content page is gone) and Import (it was under Storage).
- The two Auto theme boxes show only while the theme is Auto.

## [1.11.1] - 2026-10-09

### Changed
- Opening a clip or a collection from its card is smooth now, even while
  the page is still being laid out. The card blends into the screen as
  it grows, and back into the card as Back shrinks it, so it lands on
  the card as it looks now.
- In scroll mode the next chapter comes up from the bottom. It turns
  sideways only in Pages.
- The Look up button under a selection is gone. Translate stays, and the
  phone's own menu still offers its lookups.

### Fixed
- The first long press on a word in a clip no longer drops the
  selection, so Highlight, Read from here and Copy show the first time.
- Back to the library no longer shows the card change a moment after
  the clip has shrunk into it.

## [1.11.0] - 2026-10-09

### Changed
- All of Waypage moves in a new way, and nothing fades. A clip or a
  collection grows out of the card, tile or Continue panel you tapped and
  shrinks back into it. Settings slides in from the right, Downloads and
  dialogs grow from their button, menus grow from where you pressed.
- Collections › and Clips › move the cards you see to their new places
  while the other sections leave past the top and bottom of the screen.
  Adding or removing clips slides the list.
- Sheets drag down to close, pages follow your finger in Pages, and the
  library drifts beside the sidebar as you drag it.
- On a computer the motion is quicker and never overshoots, and buttons
  don't dip when pressed.
- Toasts and bars come in from their edge, the brightness slider slides
  away past the left edge, checkmarks grow in, and the picture viewer
  shrinks back into its picture.

### Fixed
- Dragging a picture down in the viewer now lightens the background as
  it should.

## [1.10.2] - 2026-10-09

### Changed
- The Collection widget shows only the clip to read next, with its
  Start, Continue or Read again button held to the bottom of the widget.
  The list of clips after it is gone.

## [1.10.1] - 2026-10-09

### Fixed
- A new save that failed the first time and worked on Retry now tries
  again by itself, once, before it shows as failed: the connection waking
  as Waypage comes up from a share, a site's server error, or a page
  whose first drawing timed out.
- Continue reading no longer jumps to another clip on its own. A clip
  counts as just read only when your place in it really moves, not when
  its pictures load or its text is laid out again; and when you finish a
  clip in a collection, Continue goes to the next one in it.
- A collection goes on from the chapter you read last, not from the
  first one you skipped (chapter 59 when you were at 144). Its Continue
  button, the Collection widget and Continue reading all follow that.
- The brightness slider no longer shows over the reader's settings, hides
  while a sheet is open, and sits a little further in from the edge.

### Changed
- The brightness slider stays dimmed when it only shows with the bars,
  and goes full strength while you swipe or drag it.
- No more fades: screens, sheets, cards and toasts move without fading
  in or out. With reduced motion on, a short fade is still the answer.
- The new-chapters badge on a collection pulses while its chapters save,
  and a tap on it then opens Downloads.
- The Collection widget leads with what to read: the next clip, then the
  Continue button right under it (Start or Read again when that fits),
  then the clips after it. On a short widget the button was cut off at
  the bottom, leaving only a list. Clips there show how much is left,
  without their site.

## [1.10.0] - 2026-10-09

### Added
- Save words from an email. Gmail can't share a whole message, so
  select its text, tap Share and pick Waypage: it becomes a clip of its
  own, titled by the subject (or its first line). Any text shared with
  no link in it is kept this way, and so is a long passage with a link
  inside; a link with a line or two about it is still saved as the page.
- Email files open as clips. An .eml file (Download message in Gmail on a
  computer, Save As in Apple Mail or Outlook) opens like any other file:
  the email's own layout and the pictures inside it, with the subject as
  the title and the sender and date under it. Attachments are left out.
- Brightness while reading, in the app. Swipe up or down along the left
  side of the text to make the screen brighter or dimmer; a slider shows
  on the left while you swipe, and with the reader's bars, to drag. Your
  level is kept for the next clip, and the phone's own comes back when you
  leave the reader. Turn it off in the reader's Aa settings, under Layout.

## [1.9.0] - 2026-10-09

### Added
- A highlight a day, on the home screen. Add the Waypage "Highlight"
  widget (Android and iOS): it shows one of your highlights, with its
  note and the clip it's from, a different one each day. Tap it to open
  the clip right at it.
- Import from Pocket, Instapaper, Omnivore or Raindrop. Settings, Storage
  and backup, Import: pick the export file (Pocket's CSV or HTML,
  Instapaper's CSV or HTML, Omnivore's zip, Raindrop's CSV, or any list of
  links). Choose To read or All, and Waypage saves them, keeping their
  tags, with the ones you'd archived already marked finished. A browser's
  bookmarks file works too.
- Report a problem, in Settings. Say what went wrong, then send it, open
  it as an issue on GitHub, or copy it. It adds the version, the phone and
  the last errors Waypage noted, with web addresses cut to their site and
  page, and you see all of it before it goes.
- Make room, in Settings, Storage and backup: keep only the text of the
  clips you've finished, dropping their saved pictures (they show again
  when you're online), and see your five biggest clips to open or delete.

## [1.8.1] - 2026-10-08

### Fixed
- Translate opened the Google Translate app with nothing in it. On
  Android the words now go straight to it, and its translation shows
  over the page. It works offline too, with the app's downloaded
  languages. Without the app, Translate still opens the website.

## [1.8.0] - 2026-10-08

### Added
- Highlights has a place of its own in the sidebar, under Feeds: every
  highlight in your library, grouped by clip, the latest first, with
  their notes. Search them, copy them all as Markdown, and tap one to
  open the clip right at it.
- Translate and Look up on the bar over selected words. Translate opens
  the words in Google Translate into your phone's language; Look up (for
  up to three words) opens them in Wiktionary.
- Save signed in. When an article saves as only its start, tap Sign in
  (on the toast, or in the clip's ⋯ menu): the site opens inside
  Waypage, you sign in once, and the clip saves again whole, keeping its
  highlights and your place. Settings, Saving lists the sites you're
  signed in to, signs you out of one, and signs you in to another.
  Sign-ins stay on the phone and don't sync.
- Tap a collection's "+3" badge to save its new chapters, without
  opening it.

### Fixed
- Saving a clip again kept its collection, tags and place but lost its
  highlights. They stay now.
- The bar over a selection could sit off its words when the reader had
  scrolled under the frame.

## [1.7.1] - 2026-10-08

### Added
- A Highlights button in the reader's bar, beside Read aloud (or press
  H). It lists the clip's highlights; they're no longer in the ⋯ menu.
- Select words that are already highlighted and the button under them
  says Remove highlight.
- The library shows "Opening your library" in the middle while it's
  read, instead of a blank screen.

### Fixed
- The bar of buttons over a selection could stay up after highlighting,
  until you left the app. The highlight's own toast no longer has a
  button that kept it up longer, and the selection ends properly.
- The Highlight button could hide: over a long selection it went to the
  top of the screen, under the reader's bar and the phone's Copy bar. It
  now goes to the bottom when there's no room under or over the words.
  Words in text with no paragraph of its own (lines split by line
  breaks) can be highlighted too.

## [1.7.0] - 2026-10-08

### Added
- Highlights. Select words in a clip and tap Highlight. Tap a highlight
  to add a note, copy it or remove it. "Highlights" in a clip's menu
  lists them all, and a tap on one goes to it. Highlights sync to your
  other devices, go into backups, and come out in a clip's Markdown
  export and with "Copy all".
- "Highlighted" in the library's Show menu.
- A paywalled article now says when it's only the start. Waypage saves
  pages signed out, so a subscriber's article can come as its first few
  paragraphs. Its card says "Only the start", and the clip ends with a
  link to read the rest on the site.

### Changed
- The button under a selection is now two: Highlight, and Read from
  here.
- A big library opens smoother. After the first screen of clips, the
  rest are drawn a hundred and fifty at a time instead of all at once,
  so taps and scrolling answer while they come in. With two thousand
  clips on a slowed-down phone, the longest freeze went from 0.7 seconds
  to 0.15.

## [1.6.0] - 2026-10-08

The iPhone release: what Android had and iOS didn't. Built without an
iPhone to try it on, so each of these still wants a first try there.

### Added
- iPhone: Waypage in the share sheet. Share a page from Safari or any
  app, and Waypage opens and saves it.
- iPhone: home screen widgets, Keep reading, Feeds and Favourites, as on
  Android. Keep reading also fits the lock screen.
- iPhone: feeds are checked with the app closed, and a notification says
  when there are new posts. iOS decides when that runs, so it can be late.
- iPhone: open a book, PDF, comic or note in Waypage from the Files app,
  Mail or any app's "Open in".
- iPhone: Open a file can read a file from where it is, as on Android,
  instead of always copying it.
- iPhone: your library can live in a folder you pick in the Files app,
  like one in iCloud Drive (Settings, Storage).
- iPhone: watched folders, in Settings, Content.
- iPhone: pages that build themselves with JavaScript save, drawn first
  out of sight as on Android.
- iPhone: "Wait for Wi-Fi" for saving and sync, now that Waypage can tell
  mobile data from Wi-Fi there.
- Read aloud, in Aa: "Go on to the next clip" starts the next chapter, or
  the page a clip links to, by itself at the end.

### Changed
- Watched folders are all looked in at once, so a slow memory card holds
  up only its own files.

## [1.5.1] - 2026-10-08

### Added
- A PDF, a scan or a comic on a wide window shows its pages small down
  the side, the one you're on marked. Tap one to go there.
- Drop an EPUB, a PDF or any file Open a file takes onto the window to
  bring it in. The window says "Drop to open" while you hold it there.

### Changed
- Clip pictures in the library stand taller, like collection covers, so
  more of the picture shows: in Shelf and One list rows, and in Grid.

## [1.5.0] - 2026-10-07

### Added
- Big screens. On a tablet the save field moves up beside the menu
  button, clips go two columns, and sheets open as dialogs and panels
  instead of rising from the bottom. On a laptop or a tablet held
  sideways the sidebar stays open beside the library, with your tags and
  Settings in it.
- The reader on a wide window: the contents beside the text, the section
  you're in marked, and the licence and the original link under them.
  Reader settings, Layout: "Pages on a wide window" (One, Two, Auto) and
  a switch for the contents.
- Pages go two side by side on a wide window, and so do a PDF's printed
  pages.
- A collection on a wide window shows its cover and progress beside its
  chapters. Feeds at 1280 px and wider opens a post beside the list.
- Keyboard shortcuts: / to search, D for Downloads, G then L or F, J and
  K for sections, A for reader settings, and more. Press ? to see them
  all.
- Right-click a clip for its menu. Shift-click to pick a run of clips.
- Drop a link anywhere to save it, or press Ctrl V with no field
  selected.
- The picture viewer has previous and next arrows and zoom buttons.

### Changed
- Settings on a tablet or wider is two panes: its sections down the side
  and the one you picked beside them, Storage and Sync in two columns.
- Picking several clips on a big screen puts the actions in one bar at
  the top.
- The reading-aloud card sits at the foot of the sidebar when the
  sidebar is pinned.

## [1.4.2] - 2026-10-07

### Added
- When another device read a clip further, the toast names it: "Read to
  64% on Pixel 8". On Android Waypage uses the name the phone goes by;
  elsewhere it says "your phone", "your iPad" or "your computer".
- Settings, Sync: This device's name, to call a device something else.

## [1.4.1] - 2026-10-07

### Added
- On mobile data, in Settings, Saving and in Sync: save and sync as
  always, or wait for Wi-Fi. A save made on mobile data waits in
  Downloads and goes when Wi-Fi is back; feeds, new chapters and missing
  pictures check then too. Android only, since only the app can tell.
- Watched folders have their own Settings page, Content, with a look-now
  arrow and a stop on each folder.

### Changed
- The reading-aloud card is small and movable: drag it anywhere, it
  snaps to a side and stays there. It shows the clip's name, pause and
  stop, nothing more.
- Coming back to a clip from the card lights the paragraph being read
  and brings it into view.

### Fixed
- A second scroll bar on the right in Settings and other screens: a
  scroll that ran out in a screen went on to the library underneath.

## [1.4.0] - 2026-10-07

### Added
- Reading aloud carries on when you leave the clip, for the library,
  another clip or Settings. A bar along the bottom shows what's being
  read, with pause, Stop, and a tap that takes you back to it.
- When a clip read aloud reaches its end, Read next takes the player's
  place: it opens the next chapter, or the page the clip links to as its
  next, and reads it from the top.
- Any number of watched folders: Storage lists them, each with how many
  files came from it and a Stop, and Watch another folder adds one.

### Fixed
- The Collection widget showed "problem loading widget" since 1.2.3: its
  layout used a view Android doesn't allow in widgets.

## [1.3.0] - 2026-10-07

### Added
- Where you are in a clip syncs as a place in the text, so it lands on
  the same paragraph on a phone and a tablet, whatever their width and
  type size.
- Open a clip that another device read further, and a toast says so:
  "Read to 64% on your other device. Go there."
- While Waypage is in front it checks GitHub for changes every minute,
  cheaply, so a device reading alongside catches up within the minute.

### Fixed
- Opening a clip no longer moves your place by a hair: before, opening
  on one device a clip you'd read further on another could make the
  stale place win when the two synced.
- Closing a clip sends where you got to at once, not a few seconds later.

## [1.2.4] - 2026-10-07

### Fixed
- PDFs read from where they are open in a fraction of the time. The
  file is read in one go instead of in pieces that each started from
  the file's beginning; the PDF engine stays loaded between PDFs and is
  readied after launch when there's a PDF in the library; and the pages'
  sizes come in as you read instead of all before the first page shows.
  An old PDF's cover is drawn a moment after it opens, not before.

## [1.2.3] - 2026-10-07

### Changed
- The Collection widget's Start or Continue button runs along the bottom
  of the widget, under its clips.

## [1.2.2] - 2026-10-07

### Changed
- Printed PDF pages and comics zoom in place: pinch to zoom, up to four
  times, and pan with your finger; a double tap zooms in on that spot or
  back out; on a desktop, Ctrl and the wheel. A zoomed PDF page is drawn
  again at its new size, so it stays sharp. (1.2.1 opened the page on
  its own instead.)

### Fixed
- PDFs that came in before 1.2.1 had no card picture. Each gets its
  first page as its cover the next time it opens.

## [1.2.1] - 2026-10-07

### Changed
- The speed pass, second round. At launch the library draws its first
  screen of clips and the rest right after, so a big library is on
  screen sooner. While a run of saves is on, the library's index is
  written every few seconds and at the run's end instead of after every
  page. Sync's merge runs off the main thread, so a big library's sync
  never holds a tap. The `inert` toggle on the library stays as it is
  (NOTES.md).
- PDFs read from where they are get their first page as their cover.
- A pinch on a printed page or a comic panel opens it full screen, where
  pinch and double tap zoom it. (A double tap on the page did already.)

### Fixed
- The Collection widget showed the Favourites widget's picture in the
  widget picker. It has its own now, and shows the collection's name
  with a Start button, Continue once you've read into it, or Read again
  when all of it is read; the button opens the next clip.

## [1.2.0] - 2026-10-07

### Changed
- A speed pass. In a library of hundreds of clips, every page that landed
  redrew the library by scanning every clip once per collection; the
  collections are now grouped once and kept until something moves. Sync
  compared every clip with every other to find doubles; it's one pass
  now, and it pauses between its heavy steps so a tap is answered. While
  a run of saves is on, sync waits twenty seconds between runs instead of
  four. A page landing while a screen or sheet is moving waits for it to
  settle before the library is redrawn.
- At launch the library no longer shows "Nothing saved yet" and the
  empty-library message for the moment it takes to read your clips.

## [1.1.3] - 2026-10-07

### Fixed
- PDFs read from where they are open as their printed pages, so a laid
  out book keeps its figures, code and layout. "Show as text" in ⋯ sets
  its words in Waypage's own type, for reading aloud.
- EPUBs and other books read from where they are open and come in much
  faster: the file is read once instead of a piece at a time.
- A watched folder's files come in on one card in Downloads, with
  progress, Pause and Stop. A file you open by hand shows its progress
  there too.
- A file you open by hand that's already in from the watched folder isn't
  added a second time.
- A file read from where it is says "Remove from Waypage", not "Delete
  this clip", and one removed from the watched folder isn't added back.

## [1.1.2] - 2026-10-07

### Fixed
- Books read from where they are on Android (EPUBs, PDFs, comics, and a
  watched folder's files) open again. Every read started at the beginning
  of the file, so EPUBs looked like plain zips and PDFs like damaged ones.

## [1.1.1] - 2026-10-07

### Fixed
- The library no longer jumps back while pages download: the collections
  row kept scrolling back to its start with every page that came in.
- Files from places that don't say how big a file is (some cloud folders
  and file managers) read as empty, so every book looked damaged. Waypage
  now measures them itself.
- When a file can't be read, the message says what went wrong, and a
  watched folder says which of its files it couldn't read.

## [1.1.0] - 2026-10-06

### Added
- Watch a folder (Android): pick one, like Books, in Settings, Storage.
  Each time Waypage opens, comes back or is pulled down, it adds what's
  new in it, read from where it is. Its folders become collections, and a
  file you delete there leaves Waypage too.
- After reinstalling, an empty library offers to get back the one you
  kept in Documents/Waypage.

### Changed
- Collections keep their place while chapters download into them. They
  used to jump to the front with every chapter that landed.
- Long scanned PDFs read from their file open at once: each page is drawn
  as you reach it, instead of all of them every time.
- A file's clip with up to 100 MB of pictures syncs them (20 MB before).

### Fixed
- Chapters saved twice when you saved new chapters while sync was still
  bringing them in. Clips already saved twice are cleaned up when
  Waypage opens, keeping where you were.
- Stop on sync's downloads now stops them until Waypage is next opened;
  before, they started again a few seconds later.
- The line along the bottom of the reader no longer covers the Next
  chapter card at the end of a page.

## [1.0.0] - 2026-10-06

### Changed
- Carry-on is now Waypage, with a new icon: an open book whose middle is
  a road. It's a new app, so it starts empty: send your library from
  Carry-on (Settings, Updates, "Send your library to Waypage"), or turn
  sync on with the same GitHub account. Then you can remove Carry-on.
- Sync keeps your library in a repo called waypage-data. Your
  carryon-data repo is renamed to it when you connect, with everything in
  it.
- The web version moved to danielnoam.github.io/waypage, and keeps the
  library and settings it had.

## [0.36.0] - 2026-10-06

### Added
- Getting ready for Carry-on's new name, Waypage. When Waypage comes out,
  Updates says so and gets it for you. Waypage is a new app beside this
  one, so Updates also offers "Send your library to Waypage": a backup
  you hand to Waypage from the share sheet.

## [0.35.0] - 2026-10-06

### Added
- A Collection widget on Android: pick a collection when you place it,
  and it shows the next clips to read in it. Tap a clip to read it, or
  the widget to open the collection. It follows the collection when you
  rename it.

### Changed
- The Favourites widget shows your favourite collections too, first,
  then your favourite clips.

## [0.34.2] - 2026-10-06

### Changed
- Voices for read aloud are easier to tell apart: grouped by country,
  the best ones first, and each one says what sets it apart (natural,
  female or male where the phone says, online). Google's online copy of
  a voice the phone already has is left out.
- The voice picker is a field like the font pickers.

### Fixed
- Hebrew font names have a space before their עברית sample.

## [0.34.1] - 2026-10-06

### Changed
- In the reader's settings, the theme moved from Text to Layout, next to
  scroll or pages and the margins.

### Fixed
- Opening a drop-down in a sheet, like the font picker, no longer scrolls
  the sheet and leaves it moved. The list fits where it opens, upward if
  there's more room above, and scrolls inside itself.

## [0.34.0] - 2026-10-06

### Changed
- The reader's settings are behind a gear now, not Aa, and come in three
  parts: Layout (scroll or pages, margins), Text (font, size, spacing,
  theme) and Read aloud. The part you used last opens next time.
- Fonts are picked from a drop-down, each name shown in its own face, in
  the reader and in Settings.
- Read aloud's speed is a slider, from 0.5× to 3×.
- Pulling down to refresh also checks for a new version of Carry-on.

### Added
- Read aloud: "Read footnotes" reads the notes at the end of a clip,
  which are now skipped unless you turn it on. "Skip headers and footers"
  leaves out the title, captions and whatever header or footer the site
  left in, and reads just the body.

## [0.33.0] - 2026-10-06

### Added
- Choose where your library is, in Settings under Storage and backup:
  inside Carry-on (the default), Documents/Carry-on, which you can see in
  the Files app and which stays if you uninstall, or any folder you pick,
  a memory card too. Changing it moves every clip there; a library
  already in that folder is added to yours.
- On iPhone, your library shows in the Files app, under On My iPhone.
- PDFs can be opened with Carry-on from other apps on Android.

## [0.32.2] - 2026-10-06

### Changed
- Every file you open asks whether to keep a copy or read it from where
  it is, not just comics, books and PDFs: notes, text and HTML pages too.
  A file read from where it is lives in Files and doesn't sync.
- "Restore or open a file" in Settings, a file dropped on the window in
  Chrome or Edge, and a file opened with Carry-on from the Files app can
  all be read from where they are now. When the file came without lasting
  access, the choice still shows and says how to get it.

## [0.32.1] - 2026-10-06

### Fixed
- Choosing "Read from where it is" for a PDF made a copy anyway, so the PDF
  landed in Clips and deleting it said it would leave the phone. It now
  reads from the file and lives in Files like a comic or a book does. A
  scanned PDF draws its pages from the file each time you open it.
- A scanned PDF (one with no words in it) stopped on its first page while
  opening. It now comes in.

## [0.32.0] - 2026-10-06

### Added
- PDFs open in Carry-on. A PDF with words in it becomes a clip of those
  words, so it takes your theme, your type, read aloud, search and your
  place; a scanned one comes in as its pages, read like a comic.
- When you open a comic, a book or a PDF, Carry-on asks whether to keep a
  copy or to read from the file where it is. A copy is a clip like any
  other and syncs to your other devices. Reading from the file costs
  almost nothing on the phone: its pictures stay in the file and are read
  as you open it. Those clips live in Files, and stay on this device.
- Files you open go through the phone's own picker now, which is also
  what lets Carry-on keep reading a file tomorrow.

### Changed
- A clip made from a file no longer keeps a second copy of the file
  beside it, so a comic takes about half what it did in 0.31.0. The
  copies 0.31.0 left are given back when this version starts.
- Copies of files sync like any other clip, pictures and all, as long as
  their pictures come to less than 20 MB.

## [0.31.0] - 2026-10-06

### Added
- Open your own files: an EPUB book, a Markdown or text note, an HTML
  page or a CBZ comic becomes a clip you read like any other, with your
  place, tags, collections and favourites. Tap the list button beside
  Save and Open a file, drop it on the window on a computer, or on
  Android open it with Carry-on or share it to Carry-on from another app.
- A book keeps its chapters, pictures, cover and footnotes; a comic reads
  edge to edge in its page order.
- Files have their own part of the library, after Clips, and a place in
  the sidebar. Share on a file's ⋯ sends the file itself.

### Changed
- Files stay on the device they were opened on for now: sync leaves them
  out. A backup carries them, original file included.

## [0.30.10] - 2026-10-06

### Changed
- Sync keeps what's new in Feeds the same on every device: posts you've
  looked at on one aren't counted as new on another.

## [0.30.9] - 2026-10-06

### Added
- A collection can be a favourite: open it, tap ⋯ and Favourite. It
  wears a star on its tile, shows under Favourites in the library with
  your favourite clips, and comes first in the sidebar. It keeps its star
  through a rename, a backup and sync.

## [0.30.8] - 2026-10-06

### Changed
- Fades in the app now really fade: they run on their own gentle timing
  beside the movement, where before they were over in a few frames.
- A clip or collection grows out of the card you tapped again, as it did
  before 0.30.5, and shrinks back into it on Back.
- Tapping Collections or Clips in the library responds at once: the
  library fades out and back in with the new view, instead of freezing
  for a moment and then stuttering.
- The sidebar and menus no longer catch on their first frames.
- The reader's top and bottom bars are back to their earlier colour,
  which matches the strip under the status bar.

## [0.30.7] - 2026-10-05

### Changed
- What you save from the web is now called a clip, everywhere: the
  library, sheets, Downloads, Sync, Settings and the widgets. "Page" now
  only means a web page, or a page in the reader's Pages layout. Files
  is kept for documents you bring in from the phone, when that comes.
  Nothing you saved moves: storage and sync are unchanged.

## [0.30.6] - 2026-10-05

### Changed
- Tapping Collections in the library moves the row of collections up and
  opens it out into the grid while the pages fall away; tapping Pages
  closes the pages up under their heading. Back plays it the other way.

## [0.30.5] - 2026-10-05

### Changed
- Opening a page or collection from the library scales it up from the
  card you tapped as it fades in, and Back settles it into the card.
- Settings, Downloads and the other screens slide in a short way as they
  fade in, in the same family, instead of crossing the whole screen.
- Drag the sidebar to the left to close it. It follows your finger, and
  a short drag springs back.
- The reader's top and bottom bars are a shade darker, and the time or
  pages left sits further in from the edge, centred in its bar.

## [0.30.4] - 2026-10-05

### Fixed
- Animations start the moment you tap and run smoothly: opening the
  sidebar, Settings, a page, a collection, a sheet and going back. Each
  one waited on a tenth of a second of work first, and the page and
  collection zoom repainted every frame.
- The Install button in About has its label centred.

### Changed
- Sync has Pause and Resume in place of Stop syncing, which used to
  disconnect. Disconnect from GitHub is its own button at the bottom and
  asks first.
- A sync shows in the notification shade while it runs, as downloads
  do, and keeps going with Carry-on in the background on Android. Its
  Stop pauses the sync.

## [0.30.3] - 2026-10-05

### Added
- Sync can send links only: Settings, Sync, Pages, Links only. That
  device sends and takes no page text and saves pages new to it from
  their links. Pages too stays the default, since a page can change or
  go away.
- Settings, Sync shows what a sync is doing (sending or bringing in
  pages, with a bar) and what follows it: pages saving from their links
  and pictures being fetched.

### Changed
- The next page in the reader comes up from the bottom.
- A page or collection opened from the library grows out of its card,
  and shrinks back into it.
- A collection with no cover shows its icon, big and centred, on its
  tile, inside it and in the sidebar, with no name drawn on it.
- The sidebar's collections and feeds line up with Library.

## [0.30.2] - 2026-10-05

### Fixed
- Pictures download on Android again. A new page's pictures never
  saved, so they only showed online and the page said previews were
  missing. Pages you already saved get theirs the first time Carry-on
  opens with a connection.

### Added
- Switch how a page keeps its pictures from its sheet: Previews, Full
  size or Links.
- Tap Collections in the library to see every collection in a grid, or
  Pages for the pages in none.

### Changed
- Collection and tags are picked from dropdowns in a page's sheet.
- While a collection's new chapters save, their Save button gives way to
  "Saving · See in Downloads".
- Updates and About are one section: tap the version to check for a
  newer one.
- The reader's Contents button sits on the left, beside Back.
- Pulling down to check opens its circle above the sorting and filters.
- "Pages in no collection" is just "Pages".

## [0.30.1] - 2026-10-05

### Added
- Sync is easier to set up: Settings, Sync walks you through it in three
  steps, with GitHub's sign-up and a token page already filled in.
- Add another device with a setup code. Scan it in Carry-on on the other
  phone (Settings, Sync, Scan its setup code), or copy the setup link.
- The feeds you follow sync too, with how you follow them. Each device
  checks them for new posts itself.

### Changed
- Settings, Sync is laid out like the rest of Settings.
- Add a feed is no longer in the sidebar. Add one from Feeds.

## [0.30.0] - 2026-10-05

### Added
- Sync: your library on every device, through a private GitHub repo of
  yours. Pages, tags, collections, favourites and where you are in each
  page stay the same everywhere; a page deleted on one device goes from
  the others. Pictures don't go through GitHub: each device gets its own
  from the sites, as Links, Previews or Full images like the page was
  saved. Turn it on in Settings, Sync, with a GitHub token.

## [0.29.2] - 2026-10-05

### Added
- Favourites: tap Favourite in a page's sheet (hold it in the library, or
  ⋯ in the reader). Favourites get a star on their card and their own
  choice in Show.
- A Favourites widget on Android: the four pages you favourited last, one
  tap from reading.

## [0.29.1] - 2026-10-05

### Added
- Saves from WEBTOON, Tapas and Wattpad. A WEBTOON or Tapas episode saves
  as a comic with every panel, its series, its creators and the next
  episode; a series' page offers its episodes as chapters. A Wattpad
  chapter saves whole, every page of it, and a story's page offers its
  parts. Tapas novels save as text.
- Pages shows which page of how many at the bottom left of the bar.

### Changed
- Pages turn much faster, and quick taps add up.
- The Keep reading widget can shrink to one row: the title and how far in.

## [0.29.0] - 2026-10-05

### Added
- Pages: read a page a screen at a time. Switch between Scroll and Pages
  in Aa. Tap either side or swipe to turn, or use the arrow keys.
- Home screen widgets on Android: Keep reading, which opens the page you
  were reading where you left it, and Feeds, with the newest posts.

### Changed
- On Android, Back in the library or Feeds opens the sidebar, and Back
  again puts the app away. The swipe from anywhere is gone; on iPhone
  and in a browser the sidebar opens with a swipe from the left edge.

## [0.28.4] - 2026-10-05

### Added
- On Android, feeds are read every few hours with the app closed, and a
  notification says when there are new posts. Tapping it opens Feeds,
  which reads those feeds again. Posts set to save themselves still save
  when the app is open.

## [0.28.3] - 2026-10-05

### Added
- Backups include the feeds you follow, with their settings and posts.
  Restoring follows any that aren't followed here and leaves the others
  as they are.

## [0.28.2] - 2026-10-04

### Added
- Swipe right in the library or Feeds to open the sidebar.
- Pull down at the top to check for what's new: Feeds checks its feeds,
  the library checks collections that follow a series for new chapters.
- Hold a feed (its chip or its row in the sidebar) for its settings and
  Check now.

### Changed
- A collection with new chapters shows "+2" on its cover.
- Tapping the next chapter at the end of a page turns to it with a
  slide.
- The Add a feed chip is gone from Feeds; the field at the bottom does
  that. On a touch screen, Check now gives way to pulling down.

## [0.28.1] - 2026-10-04

### Changed
- Tap a post in Feeds to read it in Carry-on without saving it; its ⋯
  saves it. The new button beside + opens it in the browser.
- The sidebar lists your three latest collections under Library and your
  three latest feeds under Feeds.
- In Feeds, the field at the bottom follows a site or feed instead of
  saving a link.
- The Select button is gone from the library: long-press a page and pick
  Select, or long-press a collection.

## [0.28.0] - 2026-10-04

### Added
- Follow a site's feed. Add a feed from the new sidebar (the menu button
  at the left of the bar): a site's address is enough, Carry-on finds its
  RSS, Atom or JSON feed.
- Feeds shows every new post in one list, by day, with chips for each
  feed. Tap + to save a post, or Save all for a day; saved posts go into
  a collection named after the feed.
- Set a feed to save its new posts by itself, and pick its pictures, its
  collection and how old a post can be before it's skipped. Feeds are
  checked every few hours while the app is open and online.

## [0.27.12] - 2026-10-04

### Changed
- The web copy is a reader of its own. Open a backup from your phone and
  its pages read here with their pictures, offline. In a browser,
  Wikipedia saves directly; other sites say to save on the phone and
  bring the page over with a backup.
- A browser keeps the library in IndexedDB instead of localStorage, which
  held only about 5 MB.

### Added
- Install Carry-on from About, where the browser offers it (on an iPhone,
  About says how: Share, then Add to Home Screen).
- Storage in a browser shows the space used and asks the browser to keep
  your pages rather than clear them when space runs low.

## [0.27.11] - 2026-10-04

### Changed
- A collection opens as a book page: its cover, how much you've read and
  the time left, Continue, new chapters to save, then its chapters with a
  tick on the ones you've read. Its tools moved into the ⋯ menu.
- Rename happens in place on the title, Reorder lets you drag chapters by
  a handle (the arrows are still there), and Remove asks in a sheet.

### Added
- What's saved, for a collection and in Storage: how much of its size is
  pictures and how much is text, which pictures are kept as links, with
  Save again to switch them.

## [0.27.10] - 2026-10-04

### Changed
- Search stays out of the way until you tap its button in the bar. It
  stays open while something is typed in it, and a second tap or Escape
  puts it away.
- Select moved out of the bar to beside Order, with the other tools for
  the list.

## [0.27.9] - 2026-10-04

### Added
- Downloads, a screen of its own behind a new button in the library's
  bar: what's downloading, pages that couldn't be saved, and what
  finished since you opened the app, each with Open. A collection being
  saved is one card with Pause and Stop, its failed pages inside it with
  Try again. The button's ring fills as everything downloads, and a
  warning dot stays while a failed page waits.
- On Android, saving keeps going with the app put away or the phone
  locked, with a progress notification that has Stop. iOS lets the page
  in progress finish for about half a minute; the rest goes on when you
  open the app again.

### Changed
- Saving cards left the library, which now shows only saved pages.
- Save again on a collection shows in Downloads like any other download,
  with Pause and Stop.

## [0.27.8] - 2026-10-04

### Fixed
- A Blogger serial that splits its posts by length (like The Zombie
  Knight Saga) no longer saves the end of the previous chapter at the
  start of a chapter and the start of the next one at its end. The
  "Click to display entire chapter at once" line is gone too. Use Save
  again on chapters saved before.

## [0.27.7] - 2026-10-03

### Added
- Three looks for the library, picked in Settings, Appearance, Library
  layout: Shelf (the default: collections as a row of book covers,
  pages listed under them), One list (collections and pages together,
  grouped by date or site) and Grid (covers three across, pages as
  picture cards).
- The library's top bar stays while you scroll, with a Search button
  that takes you up to the search field.

### Changed
- The filter capsules are now one Show dropdown (All pages, Unread,
  Finished, your tags) beside the order, over the whole library.
- The order applies to collections too: by their newest page, the one
  read last, their length or their site.
- Continue reading shows only when nothing is filtered.
- A collection with no picture gets a cover drawn from its name.

## [0.27.6] - 2026-10-03

### Added
- A collection linked to its story page shows the story's cover, like
  a Royal Road book cover, kept on the phone so it shows offline.
- A page with no picture of its own shows its site's icon, or the
  site's first letter when there's no icon.

## [0.27.5] - 2026-10-03

### Changed
- Save with options picks the collection from a dropdown (None, your
  collections, or New collection…) instead of a row of buttons.
- Its tags are a dropdown too: the tags you have, or New tag…. The ones
  picked show above it, each with × to take it off.

## [0.27.4] - 2026-10-03

### Fixed
- Going back and quickly tapping the same collection or page again no
  longer leaves the library stuck, taking no taps until you leave and
  come back.

## [0.27.3] - 2026-10-03

### Fixed
- Reading aloud no longer stops partway through a Blogger chapter whose
  lines are all inside one block, like The Zombie Knight.
- It reads an author's note's text and a list item that has a sublist,
  which it skipped before.
- It skips a closed spoiler instead of reading it out.
- In a browser, a line the voice can't say is skipped instead of ending
  the reading.

## [0.27.2] - 2026-10-03

### Fixed
- Reading aloud reads pages whose text isn't split into paragraphs, like
  Blogger serials, instead of stopping after the title and author. "Read
  from here" works on those lines too.

## [0.27.1] - 2026-10-03

### Added
- Select a word and tap "Read from here" to start reading aloud from it.

### Changed
- The read-aloud controls are in the middle of the bar along the bottom,
  which stays up while it reads.
- The reading progress line along the bottom is thicker.

### Fixed
- Reading aloud no longer stops at a line with no words, like a scene
  break ("* * *"), or when the phone's engine skips a piece without
  saying so; after a short pause it goes on.
- A notification sound or another app's short sound pauses the reading
  only while it plays, then it goes on by itself.

## [0.27.0] - 2026-10-03

### Added
- Read aloud: the speaker button in the reader's top bar reads the page
  with your phone's own voices, offline, from the paragraph on screen.
  The paragraph being read is lit up and the page follows along.
- A small player while it reads: previous paragraph, pause or play,
  next paragraph. Tap the speaker again to stop.
- It keeps reading with the screen off. Pause, skip or stop it from the
  lock screen or the notification.
- Voice and speed for reading aloud are in Aa. The voice is kept for
  each language, so a Hebrew page and an English one can each have
  their own.

### Changed
- The page no longer puts the reader's bars away when it scrolls itself
  to follow the voice.

## [0.26.0] - 2026-10-03

### Added
- Blogger serials save as whole chapters: a chapter spread over several
  posts (a label like "ch12") becomes one page, read from the blog's
  feed, and the blog's home or contents page lists every chapter.
- A collection's Chapters button: look for new chapters, save previous
  or next ones, link it to the story's page, and save its pages again.
- Link a collection to its story page (a Royal Road fiction page, an
  AO3 work). New chapters come from its chapter list, which also finds
  chapters added in between, and the collection shows a book icon.
- Save again: download a collection's pages again with other pictures
  or the author's edits. Each keeps its place, tags and read position.
- Export a whole collection as EPUB, one HTML file, PDF or Markdown,
  then save it to your phone or send it.

### Changed
- Folders are now called collections.
- The library's sort is our own menu, not the system's.
- The reader's bars: a tap on the page shows them, and any scroll hides
  them again. Scrolling up no longer brings them back.
- Every button, chip, row and tile answers a press, with no grey flash
  or blue outline. The options button beside Save matches it.
- Unread and Finished keep collections whole, as tiles, and list only
  the pages in no collection.

## [0.25.2] - 2026-10-03

### Added
- Export a page as PDF, HTML, EPUB, Markdown or the site's page source,
  from Export in the page's ⋯ menu. Save it to your phone (Android asks
  where; on iPhone it goes to Files) or send it.
- Markdown export: the page's text with its headings, lists, quotes,
  tables and links, for a notes app. Pictures link to the full image on
  the site.

### Changed
- ⋯ is shorter: Send, Send as EPUB, Print and Send page source are now
  all in Export.

## [0.25.1] - 2026-10-03

### Fixed
- Ordinary pages, like a news story, no longer get taken for a list of
  chapters. Dates such as "Sep 12" and a site's menus counted as
  chapter links.
- When a page is read as a list of chapters, Save with options now
  offers "Save it as one page instead".

## [0.25.0] - 2026-10-03

### Added
- New chapters: a folder saved with Save next or from a chapter list
  can look for chapters after its last one. Tap Check under the
  folder's chapters, or let it check by itself once a day when you're
  online (Settings, Appearance, Library). A folder with new chapters
  shows "2 new" on its tile, and Save next saves them.
- Royal Road, Archive of Our Own, Scribble Hub and FanFiction.net save
  just the chapter, with the author's notes kept and set apart, and
  without menus or comments. A story's own page gives every chapter,
  even when the site lists them over several pages.
- "Send page source" in a page's ⋯ menu sends the original page as a
  file, for a site that saves badly.

### Fixed
- Royal Road chapters no longer include the hidden lines saying the
  story was taken from Royal Road.
- Archive of Our Own works marked for adults save instead of saving the
  "this work could have adult content" notice.
- FanFiction.net chapters know their next chapter.

## [0.24.0] - 2026-10-03

### Added
- Ten fonts to read in: Source Serif, Literata, Lora, Merriweather,
  EB Garamond, Instrument Sans, Inter, Atkinson Hyperlegible,
  OpenDyslexic and your phone's own System font. All work offline.
- Hebrew fonts: Frank Ruhl Libre, David Libre, Assistant and Heebo. A
  Hebrew page uses the one matching your font's style, or the one you
  pick under "Hebrew" in Aa.
- Six more themes: Slate, Solarized, High contrast, Black, Dusk and
  Solarized Dark. Auto can switch between any light and any dark theme
  (Settings, Appearance).
- Margins: Narrow, Normal or Wide.
- "Reset text" puts size, spacing, margins and fonts back.

### Changed
- Text size is a slider from 14 to 32 px (the small and large A still go
  one step at a time), and line spacing a slider from 1.20 to 2.20.
  Both show their value.
  Your current size and spacing carry over.

## [0.23.2] - 2026-10-03

### Changed
- Comics are chosen, not guessed: a plain Save always saves an article.
  To save a comic, tap the options button next to Save (it takes the
  link you typed), pick "Comic" under "Save as", then Previews, Full or
  Links. Save next keeps a comic's choice for the chapters after it.
- "Save several" is now "Save with options", with "Save as" and
  "Images" right under the links.

### Fixed
- Articles with several big pictures no longer save as comics.

## [0.23.1] - 2026-10-03

### Fixed
- Filling in chapters with Save several now puts them in the list's
  order among the chapters already in the folder, instead of at the
  end.

### Added
- "Sort by chapter" while reordering a folder puts its pages in order by
  the chapter number in their titles or addresses.

## [0.23.0] - 2026-10-03

### Added
- Pause a run of saves into a folder, from its card or beside Save next.
  It waits after the page in progress, and Resume carries on from there.
- Save several skips pages you already have, and says how many. Untick
  it to move them into the folder in the list's order instead.
- Settings › Storage is grouped by folder, biggest first, with pages in
  no folder as one more group. Tap a group to see its pages by size.

### Changed
- A run of saves is one card from start to end, "3 of 10 saved", that
  keeps its height, so the library no longer jumps as each page comes
  and goes. Pages that fail show on their own cards once the run ends.
- The reader's top bar and foot are a step darker than the page in Paper
  and Sepia, and a step lighter in Night.

## [0.22.0] - 2026-10-03

### Added
- Comics and manga: a chapter that is a column of pictures saves as an
  image chapter, its panels in order and full size whatever the image
  setting, without the site's logo, ads or thumbnails.
- Image chapters read edge to edge with no gaps. A tap shows or hides
  the bar, a double tap opens the panel to zoom.
- Save next 5, 10 or All asks first when the last chapters were large:
  "about 7.3 MB each, so 10 more is about 73 MB".
- Image chapters keep their layout in a book.

### Changed
- Pictures are fetched with the page's site as Referer, as a browser
  does, so sites that refuse pictures linked from elsewhere let them
  through.

## [0.21.0] - 2026-10-03

### Added
- Paste a web novel's contents page and Carry-on lists its chapters in
  Save several, oldest first, with a folder named after the novel, for
  you to check before saving. In Save several, one link offers "Find
  chapters on this page" for contents pages that also carry a long
  description.
- Books get a cover: the first picture, or a title card with the title
  and the site. A folder's book opens on its cover.
- A list over 50 pages asks before saving, and a long run waits as one
  card, "48 pages waiting to go into Skyward", with Stop.

### Changed
- Pages in a long run save half a second apart, so the site isn't
  hammered.

## [0.20.0] - 2026-10-02

### Added
- Send a page as an EPUB book from the reader's ⋯ (or a long press in
  the library), for an e-reader app or a Kindle through Send to Kindle.
  Its pictures, contents, language and right-to-left direction come
  along, with the Wikipedia licence line and the link to the original.
  A folder's EPUB tile makes one book of all its pages, in order.
- Print or save as PDF from the same menu, through the phone's own
  print screen (Save as PDF is one of its printers).
- Save previous: a folder's first page offers to save the pages before
  it, and they go in front.
- "All" next to 1, 5 and 10 saves every next (or previous) page there
  is, with Stop to end it early.
- Settings, Appearance can turn off Continue reading.

### Changed
- A folder's tools are at the top, as tiles: Add pages, Select,
  Reorder, Rename, EPUB and Remove.
- Search is always at the top of the library, and All, Unread and
  Finished sit below the folders, just above the pages.

### Fixed
- A card's Retry no longer draws over the save bar when scrolling.

## [0.19.0] - 2026-10-02

### Added
- Pick several pages and change them together. "Select" (the tick
  icon in the library, or in a folder) turns taps into picks; a bar along
  the bottom then adds or removes tags, moves them into a folder, marks
  them read or unread, or deletes them. A long press on a folder picks
  all its pages.
- Press and hold a page in the library or a folder for its menu without
  opening it: open, share, send, the original, tags, folder, mark as
  read, select, full images and delete. Right-click does the same on a
  computer.
- Contents in the reader: the list icon jumps to any heading of a long
  page, with the part you're in marked.
- Tap the text to hide the reader's bar, and tap again to bring it back.
  While the bar is up, the bottom shows the part you're reading and the
  minutes left.

### Changed
- The library is in sections: Continue reading (the page you read last),
  Folders as a row of tiles, then your pages. A sort menu orders them by
  newest saved, last read, longest or site. Tags sit behind their own
  chip so Unread and Finished stay in reach. Search opens from its icon,
  and Settings has a gear.
- Cards only mention offline when something needs a look ("2 previews
  missing", "Images online"); "Offline ready" is gone from every card.
- Settings is a short menu: Appearance (theme and reading type
  together), Saving, Storage and backup, Updates and About, each on its
  own screen. On a computer the menu stays on the left.
- The reader's ⋯ is in groups: Share, Send and Original at the top, then
  this page's tags and folder, the series, and the rest. Original moved
  there from the bar.

## [0.18.0] - 2026-10-02

### Added
- Back up the whole library to one file: Settings, Backup, "Back up the
  library" makes a file with every page, its pictures, tags, folders and
  where you were, and hands it to the share sheet so you can keep it in
  your files, a cloud drive or an email. "Restore or open a file" brings
  it back on a new phone or after reinstalling. When a page is in both,
  the copy saved last is kept.
- Share a page from ⋯: "Share link" sends its address, and "Send as a
  file" sends the page itself as one HTML file, with its pictures inside,
  that opens in any browser. Opened in Carry-on, it comes back into the
  library with its tags and folder.

## [0.17.0] - 2026-10-02

### Added
- Big pictures are made smaller on the phone. A preview wider than the
  screen needs is redrawn at 480 px, so a news site's 3 MB photo takes
  about 40 KB. Logos and diagrams with see-through parts stay sharp
  PNGs.
- Wikipedia pictures carry their own credit under the caption, like
  "Jane Doe, CC BY-SA 4.0", and in the full-screen view.
- Save full images for one page: ⋯ swaps its previews for the full
  pictures, for a map, a diagram or a comic. Save several has the same
  choice for everything it saves, without changing Settings.
- Each folder shows its size, on its card and on its screen.
- Save next works on pages saved before 0.10.0: the first time, it
  looks at the original page for the next link.

### Fixed
- A caption with a link in it was spread out in pieces across the line.
- Pages saved with full images no longer download each picture again
  when you read them online.

## [0.16.0] - 2026-10-02

### Added
- Search your library. Titles, sites, tags and folders match as you
  type, and a moment later the words of every saved page too, with the
  sentence they're in shown on the card. Every word you type has to be
  there. Case, accents, Hebrew niqqud and Arabic harakat don't matter,
  so "שלום" finds "שָׁלוֹם". The filter chips still apply.

## [0.15.0] - 2026-10-02

### Added
- Reorder a folder: Reorder on its screen puts up and down buttons on
  each page; Done puts them away. Next and Previous follow the new order.
- Remove a folder, keeping its pages in the library, or delete it with
  all its pages (asked once more first).
- Add pages from a folder's screen: Save several opens with that folder
  picked, and you're back on the folder when it's done.
- A Save several button beside Save, so you don't need to paste a list
  first.
- Tags in Save several, given to every page it saves.

### Fixed
- A stray "null" under a page's controls in ⋯, and at the end of a
  folder with no next link.

## [0.14.0] - 2026-10-02

### Added
- Tap an image in a saved page to see it full screen. Pinch or double-tap
  to zoom, drag to look around, and swipe down, tap ×, or go back to
  close it. It shows the full image when you're online and the saved
  preview when you're not, with its caption underneath.

### Changed
- Behind the scenes, the code now uses the same names for things as the
  app and its notes do. Nothing you'd notice.

## [0.13.0] - 2026-10-02

### Added
- A thin line along the bottom of the reader shows how far through the
  page you are. It fills from the right on Hebrew and Arabic pages.

### Changed
- The reader's top bar slides away while you read on down, and comes
  back when you scroll up a little, reach the top or the end, or open Aa
  or ⋯.

## [0.12.0] - 2026-10-02

### Added
- Pages that build themselves with JavaScript can be saved on Android.
  When a page comes back as an empty shell, or a browser check, Carry-on
  lets it draw itself out of sight, then saves the text it drew. The
  card says "Letting the page draw itself" meanwhile. The saved copy is
  still plain text and images, with no scripts. iOS still says it can't
  save these yet.

## [0.11.0] - 2026-10-02

### Added
- Settings has an Updates section: the version you have, whether a newer
  one is out (checked at each launch, or with Check for updates), and the
  update itself, with its download progress and what's in it.
- What's new: every version's changes, from Settings. After an update,
  the library says "Updated to 0.11.0" with a What's new button, once.

### Changed
- The library's update bar now only tells you a new version is out; View
  opens Settings at Updates, where the download and install happen. It
  can be dismissed with ×.

## [0.10.0] - 2026-10-02

### Added
- Follow a site's "next chapter" link. Pages now remember their next
  link when saved (rel="next", or a link worded Next, Next chapter, הפרק
  הבא and the like, on the same site). At the end of such a page, "Next
  on …" saves the next page and opens it.
- "Save next 1 · 5 · 10" in ⋯ and on a folder's screen follows the chain,
  saving each page into the folder in order, and says when it reached
  the last one. A page not yet in a folder starts one named after the
  series ("The Long Road - Chapter 1" makes "The Long Road").
- Rename a folder, from the bottom of its screen.

### Changed
- A saving card now shows it's working: a turning spinner, a bar that
  sweeps while the page downloads and then fills as images are saved, and
  the seconds it has taken once past five ("Getting the page · 12 s").

## [0.9.0] - 2026-10-02

### Added
- Save several pages at once: paste (or share) more than one link and
  "Save several" opens with them one a line, to check or edit, and a
  folder to save them into (none, one you have, or a new one).
- They save one after another; the rest show "Waiting" until their turn.
  Pages in a folder keep the order of the links, and a link you'd
  already saved joins the folder instead of saving twice. One message
  sums up how it went; a link that failed keeps its card with Try again,
  which saves it into the same folder.

## [0.8.0] - 2026-10-02

### Added
- Folders, for pages read in order like a web novel's chapters. In ⋯,
  put a page in a new folder or one you already have; a page is in one
  folder at most, in the order you added it.
- The library shows a folder as one card, with how many pages are read
  and which is next. Its screen lists the pages in order with a Start or
  Continue button.
- Next and previous inside a folder: a "Next in …" link at the end of
  the page, and both directions in ⋯. The page changes in place, so back
  still returns to the folder.
- Unread, Finished and tag filters list a folder's pages one by one,
  each card naming its folder.

## [0.7.0] - 2026-10-02

### Added
- Tags: ⋯ in the reader opens "This page", where you add tags (type one
  and press Enter, or tap one you've used before) and remove them. A page
  can have any number. They show on its library card.
- Filter chips above the library: All, Unread, Finished and one for each
  tag. The choice is remembered.

### Changed
- Delete moved from the reader's top bar into the ⋯ sheet, so it's
  harder to hit by accident.

## [0.6.0] - 2026-10-02

### Added
- Retry on a library card whose previews are missing: it downloads them
  again into the page, and the card turns "Offline ready" once they're
  all there. Shown only when you're online.

## [0.5.0] - 2026-10-02

### Added
- Reading progress: a page reopens where you left it, and its library card
  says how much is left ("6 min left") with a thin line, or "Finished"
  once you've read to the end. A finished page opens at the top again.

## [0.4.0] - 2026-10-02

### Added
- Aa in the reader: a sheet rises from the bottom with text size (five
  steps), line spacing (tight, normal, loose), font (serif or sans) and
  theme. Changes show on the page as you make them; tap the page or go
  back to close it.
- Settings has a Reading section with the same text size, spacing and
  font, and a sample line to judge them by.

### Fixed
- Hebrew pages that don't label their own direction (ynet) are now saved
  right to left, judged by their letters. Pages already saved without it
  open right to left too.

## [0.3.1] - 2026-10-02

### Fixed
- Saving a page from some news sites (ynet among them) stayed on "Saving"
  forever. Requests now look like the phone's browser, a site that doesn't
  answer gives up after 30 seconds, and an image after 20.
- A save that fails now stays in the library as a card with the reason,
  "Try again" and "Remove", instead of a message that was gone in three
  seconds.
- Hebrew and other right-to-left pages are saved and read right to left,
  in the reader and on their library card.
- A page's own headline no longer appears twice at the top of the saved
  page.

## [0.3.0] - 2026-10-02

### Added
- Share to Carry-on (Android): share a page from Chrome or any app and it
  is saved straight away. Sharing a page you already saved opens it.
- Settings, from the button at the top of the library: theme, how images
  are saved (previews, full images, links only), storage used by each
  page, the version and "Check for updates".
- Motion: the reader and Settings slide in over the library on a spring,
  new cards and the update bar settle into place, save progress fills
  smoothly, and changing theme cross-fades. With Reduce Motion on, all of
  it becomes a short fade.

### Changed
- The theme now follows the phone's light or dark setting until you pick
  one in Settings ("System", Paper by day and Night by night).

## [0.2.0] - 2026-10-02

### Added
- Saving: paste a link (or a message with a link in it) and the page is
  saved for offline reading. Wikipedia articles come through Wikipedia's
  own API with the CC BY-SA licence line; other pages are reduced to the
  article.
- Image previews are saved with each page and the full image loads in
  their place when you're online. A preview that couldn't be saved shows
  the image's description and "Image loads when you're online".
- Videos (YouTube, Vimeo, Wikipedia) become a card with a saved thumbnail
  that opens the video when you're back online.
- The reader: the saved page in your theme, an Offline pill, Original to
  open the page in your browser, and Delete.
- Library cards with save progress, reading time, size and whether the
  page is fully offline.
- The Android app updates itself: when a newer version is released, a bar
  above the link box offers to download it and opens Android's installer.
  On iPhone the bar opens the release page for AltStore or SideStore.

### Changed
- An Android build signed with a keystore that has no "carryon" key now
  stops with a message saying so, instead of failing inside the signer.

## [0.1.0] - 2026-10-02

### Added
- The app shell: an empty library, the Paper, Sepia and Night themes, and
  the bundled reading fonts.
- Android and iOS builds from the same files, started from LifeLog's
  workflows.
