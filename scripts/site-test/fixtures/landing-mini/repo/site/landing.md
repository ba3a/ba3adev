---
layout:
  hero: gitlog
  visual:
    hero: pre
    problem: pre
    timeline: ul
    spec-example: blockquote
    quick-start: ul
  dogfood: terminal
  when: span
  wordmark: true
  brand: 0
  strings:
    terminal_title: "lintel — demo"
    hero_terminal: A made-up git log of the made-up door checker.
    problem_terminal: A made-up shell script of the steps that one door check needs.
    dogfood_terminal: A made-up run of the door checker on its own list.
---

<div class="section-marker" id="hero"></div>

###### For people with many doors

# Name each door. Check each door. Ship the list.

Lintel is a pretend tool for the tests. It reads a list of made-up doors and tells you which door is wrong.

[Get it on the fixture host →](https://code.example/fixture/lintel) [Read the steps](#quick-start)

- Made up from the first line
- Plain text in, plain text out
- Any system
- MIT licensed

```console
$ git log --format='%h %s'
d4e5f60 feat: Check the width of each door
e5f6071 feat: Read the list of doors
…
f607182 docs: Add the guides
```

<div class="section-marker" id="problem"></div>

###### The problem

## A list of doors grows a script

A door has a width, a height and a hinge. You check each one with a line of shell, and the lines pile up.

```bash
# read the list
cat doors.txt
# check the width
awk '$2 < 60 { print "narrow: " $1 }' doors.txt
# check the height
awk '$3 < 190 { print "low: " $1 }' doors.txt
```

<div class="section-marker" id="timeline"></div>

###### Your morning

## One list. One run.

- **Step one** · Write the list of doors.
- **Step two** · *you* · Run `lintel check doors.txt`.
- **Step three** · Read the report and fix one door.

<div class="section-marker" id="spec-example"></div>

###### The input

## A list is just text

One door on each line: a name, a width and a height.

> front 90 210
> back 70 200
> shed 55 180

<div class="section-marker" id="features"></div>

###### Why it is small

## Few parts, so little to break

- **📏 Exact.** Each rule is one number. You can read them all in a minute.
- **📄 Plain.** The list is a text file. Any editor opens it.

<div class="section-marker" id="dogfood"></div>

###### Dogfooding

## Lintel checks its own list

The repository of Lintel keeps a list of its test doors. The tool checks that list on each change.

- **3** · doors in the list
- **1** · door that is too narrow
- **2** · guides in the repository

```console
$ lintel check doors.txt
Doors with a problem (1)
  shed: 55 is narrower than 60
doors.txt: 3 door(s) checked, no failures
```

<div class="section-marker" id="quick-start"></div>

###### Quick start

## Check your doors

- Write `doors.txt`.
- Run `lintel check doors.txt`.
- Read the report.

<div class="section-marker" id="final-cta"></div>

## Check one door today

Write one line. Run one command.

[Get Lintel](https://code.example/fixture/lintel) [Read the guides](https://code.example/fixture/lintel/tree/main/docs)

---

Lintel · MIT · made up for the tests. Nothing here is real.
