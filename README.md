# Daymark

Daymark is a calm, local-first calendar built with React, TypeScript, and Vite.
Events are saved in your browser's local storage; no account or backend is
required.

The interface uses Tailwind CSS, shadcn/ui-style React components, and Lucide
icons. Shared light/dark theme, spacing, and radius tokens live in
`src/daymark.css`; reusable UI primitives are in `src/components/ui/`.

Create events from the week grid by clicking a time or dragging across a time
range. Events have a start and end date; timed events also have start and end
times, while all-day ranges include both dates. Events can also include a
location, an optional HTTP(S) link, and notes. Multi-day events appear as
continuous bars in the month view and week all-day row. Drag timed events to
move them, or drag their lower edge to change their end time. Select an event
to edit its details or delete it. Existing saved events are migrated when the
calendar loads. In Week view, use Show weekends to hide or restore the Saturday
and Sunday columns. Use the theme button in the toolbar to switch between light
and dark mode.

Calendar groups and calendars are saved locally. Create, rename, recolour, show,
or hide groups; deleting a group asks for confirmation and removes its events.
The read-only Singapore Holidays calendar is included by default with 2027
public holidays.

## Run locally

```sh
npm install
npm run dev
```

Open the local URL printed by Vite.

## Test and build

```sh
npm test
npm run build
```
