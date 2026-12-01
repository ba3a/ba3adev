---
title: Checking the route with a script
date: 2025-03-11 10:00
tags: [dev/testing, coffer, tumble]
series: fixture-trail
seriesPosition: 2
summary: A highlighted script, a long line, a wide table and enough headings for a table of contents.
---

The second part of the trail has no walking in it. It checks the route of the
[first part](/devlog/photo-walk/) with a short script for [the stand-in tool](project:coffer).

![The same drawing of a window above the word View.](../photo-walk/view.jpg "The first stop again, outside the walking notes.")

## The input

The script reads the stops from a list. Every stop has a name and the minutes it
takes to reach it.

## The script

The check adds the minutes and fails when the walk is too long.

```js
const stops = [
  { name: 'crane', minutes: 0 },
  { name: 'boards', minutes: 8 },
  { name: 'ferry steps', minutes: 12 },
];

const total = stops.reduce((sum, stop) => sum + stop.minutes, 0);
if (total > 30) throw new Error(`the walk takes ${total} minutes`);
```

### One long line

The next line is long on purpose. It must scroll inside its block.

```js
export const summary = stops.map((stop, index) => `${index + 1}. ${stop.name.toUpperCase()} after ${stop.minutes} minutes of walking along the water`).join(' -> ');
```

## The result

The table is wide on purpose.

| Stop        | Minutes | Distance in metres | Surface under the feet | Shelter from the rain | Nearest imaginary landmark   | Note written during the walk       |
| ----------- | ------: | -----------------: | ---------------------- | --------------------- | ---------------------------- | ---------------------------------- |
| crane       |       0 |                  0 | cobblestones           | none                  | the rusty counterweight      | Start here and look at the water.  |
| boards      |       8 |                550 | wooden_planks_and_rope | a_small_awning        | the_noticeboard_of_the_ferry | The planks are slippery when wet.  |
| ferry steps |      12 |                800 | granite                | the waiting room      | the green lantern            | The walk ends at the lowest step.  |

## What the check does not do

It does not measure anything. Every number in this post is made up.
