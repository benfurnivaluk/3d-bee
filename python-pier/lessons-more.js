/* Exam-style fifth jobs for the first eight stalls, then the far end of the pier.
   Same format as lessons.js. Tasks and tests can also have
     files: {name: text}      files that exist before the program runs
     wantFile: {name: text}   (tests only) what a file must hold afterwards */
const EXAM = {
rock: { type:'code', title:'One print, three lines',
  learn:`<p>Inside a string, <code>\\n</code> means "start a new line". It takes up no space on the screen.</p>`,
  task:`Using <b>one</b> <code>print</code> only, display this address:<pre>Python Pier\nSea Road\nWhitby</pre>`,
  start:`print("Python Pier")\n`, hints:['Everything goes inside one pair of speech marks.','Put \\n where each new line should start, with no spaces round it.'],
  need:[[/^(?!(?:[\s\S]*\bprint\b){2})/,'That works, but use only one print.']], tests:[{want:'Python Pier\nSea Road\nWhitby'}],
  answer:`print("Python Pier\\nSea Road\\nWhitby")` },
tickets: { type:'code', title:'Username maker',
  learn:`<p>Read exam questions twice and underline each thing the program must do: the inputs, the process and the output.</p>`,
  task:`A pier app makes usernames. Ask for a first name, then a surname, then a two-digit year. Join the surname, first name and year with no spaces. For zara, khan and 26:<pre>Username: khanzara26</pre>`,
  start:``, hints:['You need three input lines, in the order the question gives them.','print(f"Username: {surname}{first}{year}")'],
  tests:[{in:['zara','khan','26'],want:'Username: khanzara26'},{in:['owen','rees','09'],want:'Username: reesowen09'}],
  answer:`first = input("First name? ")\nsurname = input("Surname? ")\nyear = input("Year? ")\nprint(f"Username: {surname}{first}{year}")` },
chippy: { type:'code', title:'Pounds and pence',
  learn:`<p>There are 100 pence in a pound. That is a job for <code>//</code> and <code>%</code>.</p>`,
  task:`Ask for an amount in pence, as a whole number. Print it as pounds and pence. For 1234:<pre>£12 and 34p</pre>`,
  start:``, hints:['Turn the input into an integer first.','pence // 100 gives the pounds. pence % 100 gives what is left.'],
  tests:[{in:['1234'],want:'£12 and 34p'},{in:['99'],want:'£0 and 99p'},{in:['500'],want:'£5 and 0p'}],
  answer:`pence = int(input("Pence? "))\nprint(f"£{pence // 100} and {pence % 100}p")` },
wheel: { type:'code', title:'Shortest queue',
  learn:`<p>Good answers cover every case. When you compare two numbers there are three: smaller, larger and equal.</p>`,
  task:`Ask how many people are in queue A, then queue B. Print <code>Queue A</code> or <code>Queue B</code>, whichever is shorter. If they match, print <code>Same</code>.`,
  start:``, hints:['Use int() on both inputs, or "9" will count as bigger than "10".','You need if, elif and else.'],
  tests:[{in:['4','9'],want:'Queue A'},{in:['10','9'],want:'Queue B'},{in:['6','6'],want:'Same'}],
  answer:`a = int(input("Queue A? "))\nb = int(input("Queue B? "))\nif a < b:\n    print("Queue A")\nelif b < a:\n    print("Queue B")\nelse:\n    print("Same")` },
pennies: { type:'code', title:'Total and average',
  learn:`<p>An average is the total divided by how many there are. <code>/</code> always gives a float, so 15 / 5 shows as <code>3.0</code>.</p>`,
  task:`Ask for 5 whole numbers, one at a time. Then print the total and the average. For 1, 2, 3, 4, 5:<pre>Total: 15\nAverage: 3.0</pre>`,
  start:``, hints:['Start with total = 0. Put the input inside a loop that runs 5 times.','After the loop, divide the total by 5.'],
  need:[[/\bfor\b/,'Use a for loop, so you only write the input line once.']],
  tests:[{in:['1','2','3','4','5'],want:'Total: 15\nAverage: 3.0'},{in:['10','0','4','7','2'],want:'Total: 23\nAverage: 4.6'}],
  answer:`total = 0\nfor i in range(5):\n    total = total + int(input("Number? "))\nprint(f"Total: {total}")\nprint(f"Average: {total / 5}")` },
ghost: { type:'code', title:'Stop at zero',
  learn:`<p>Sometimes a special value means "I've finished". Here that value is 0.</p>`,
  task:`Passengers get on in groups. Keep asking for a group size until someone types 0. Then print how many passengers there are altogether. For 4, 2, 5, 0:<pre>Passengers: 11</pre>`,
  start:``, hints:['Ask once before the loop, and again at the end of each trip round it.','while group != 0: add group to the total, then ask again.'],
  need:[[/\bwhile\b/,'Use a while loop, because you do not know how many groups will come.']],
  tests:[{in:['4','2','5','0'],want:'Passengers: 11'},{in:['0'],want:'Passengers: 0'}],
  answer:`total = 0\ngroup = int(input("Group size? "))\nwhile group != 0:\n    total = total + group\n    group = int(input("Group size? "))\nprint(f"Passengers: {total}")` },
claw: { type:'code', title:'Find the biggest',
  learn:`<p>To find the biggest item by hand, remember the best so far. Look at each item, and swap your answer if you see a better one.</p>`,
  task:`Print the largest number in the list <b>without</b> using <code>max()</code> or sorting.<pre>Biggest: 88</pre>`,
  start:`scores = [41, 67, 12, 88, 53]\n`, hints:['Start with biggest = scores[0].','Loop through the scores. If score > biggest, store score in biggest.'],
  need:[[/^(?![\s\S]*\b(max|sort|sorted)\s*\()/,'The question says not to use max() or sorting.'],[/\bfor\b|\bwhile\b/,'Use a loop to look at each score.'],[/\bif\b/,'Use an if to compare each score with the biggest so far.']],
  tests:[{want:'Biggest: 88'}],
  answer:`scores = [41, 67, 12, 88, 53]\nbiggest = scores[0]\nfor score in scores:\n    if score > biggest:\n        biggest = score\nprint(f"Biggest: {biggest}")` },
ices: { type:'code', title:'Check the PIN',
  learn:`<p>A function can return <code>True</code> or <code>False</code>. That makes it easy to use in an <code>if</code>.</p>`,
  task:`Write a function <code>valid_pin</code> that takes a string called <code>pin</code>. Return <code>True</code> if it is exactly 4 characters long, and <code>False</code> if not.`,
  start:`def valid_pin(pin):\n    # your code here\n    return None\n\nprint(valid_pin("1234"))`, hints:['len(pin) gives the number of characters.','You can use an if and an else, or just return len(pin) == 4.'],
  tests:[{after:'print(valid_pin("1234"))',want:'True'},{after:'print(valid_pin("123"))',want:'False'},{after:'print(valid_pin("12345"))',want:'False'}],
  answer:`def valid_pin(pin):\n    return len(pin) == 4\n\nprint(valid_pin("1234"))` },
};
for (const s of STALLS) s.tasks.push(EXAM[s.id]);

STALLS.push(
{ id:'photo', far:true, name:'Photo booth', topic:'Working with strings', hue:'#b03a8c', tasks:[
  { type:'code', title:'Loud captions',
    learn:`<p>Strings come with their own tools, called <b>methods</b>. <code>.upper()</code> gives you capitals and <code>.lower()</code> gives you small letters. <code>len()</code> counts the characters, spaces included.</p>`,
    task:`Change the caption to <code>seagull attack</code>, and make it print in capitals.`,
    start:`caption = "beach day"\nprint(caption.lower())\nprint(len(caption))`, hints:['Change the string on line 1 and the method on line 2.'],
    need:[[/\.upper\s*\(/,'Type the caption in small letters and let .upper() do the work.']], tests:[{want:'SEAGULL ATTACK\n14'}],
    answer:`caption = "seagull attack"\nprint(caption.upper())\nprint(len(caption))` },
  { type:'predict', title:'First and last',
    learn:`<p>Characters have index numbers, just like items in a list. <code>[0]</code> is the first and <code>[-1]</code> is the last.</p>`,
    code:`word = "pier"\nprint(word[0] + word[-1])`, options:['pi','pr','er','p-1'], right:1, why:'word[0] is p and word[-1] is r. The + joins them.' },
  { type:'code', title:'Wrong initials',
    learn:`<p>Your photo prints with your initials in the corner. Or it should.</p>`,
    task:`Fix the program so that Zara Khan gets <code>ZK</code>.`,
    start:`first = input("First name? ")\nlast = input("Last name? ")\nprint(first[1] + last[1])`, hints:['Which letter does index 1 give you?'],
    tests:[{in:['Zara','Khan'],want:'ZK'},{in:['Owen','Rees'],want:'OR'}],
    answer:`first = input("First name? ")\nlast = input("Last name? ")\nprint(first[0] + last[0])` },
  { type:'code', title:'Name the file',
    learn:`<p>A <b>slice</b> takes a chunk. <code>"rollercoaster"[0:4]</code> is <code>roll</code>. It starts at 0 and stops before 4.</p>`,
    task:`Ask for a name. Print its first three letters in capitals, a dash, then the number of letters in the whole name. For zara:<pre>ZAR-4</pre>`,
    start:`name = input("Name? ")\n`, hints:['name[0:3] gives the first three letters.','Add .upper() to the slice, and use len(name) for the number.'],
    tests:[{in:['zara'],want:'ZAR-4'},{in:['Bob'],want:'BOB-3'},{in:['christopher'],want:'CHR-11'}],
    answer:`name = input("Name? ")\nprint(f"{name[0:3].upper()}-{len(name)}")` },
  { type:'code', title:'Secret message',
    learn:`<p>Every character has a number. <code>ord("a")</code> is 97, and <code>chr(97)</code> is "a". Add 1 to the number and you get the next letter.</p>`,
    task:`Ask for a word. Print it with every letter moved on by one, so <code>hal</code> becomes <code>ibm</code>. We won't test the letter z.`,
    start:`word = input("Word? ")\nsecret = ""\n`, hints:['Loop with for letter in word:','Inside the loop: secret = secret + chr(ord(letter) + 1). Print secret after the loop.'],
    need:[[/\bfor\b|\bwhile\b/,'Use a loop to go through the letters.']], tests:[{in:['hal'],want:'ibm'},{in:['pier'],want:'qjfs'}],
    answer:`word = input("Word? ")\nsecret = ""\nfor letter in word:\n    secret = secret + chr(ord(letter) + 1)\nprint(secret)` },
]},
{ id:'dodgems', far:true, name:'Dodgems', topic:'And, or and not', hue:'#c2410c', tasks:[
  { type:'code', title:'Who can drive?',
    learn:`<p><code>or</code> is true if at least one side is true. <code>and</code> is only true if both sides are. <code>not</code> flips true to false.</p>`,
    task:`This 12-year-old is stuck in the passenger seat. Get them driving <b>without</b> changing their age or the rule.`,
    start:`age = 12\nwith_adult = False\nif age >= 14 or with_adult:\n    print("Drive")\nelse:\n    print("Passenger seat")`, hints:['Only one side of the or needs to be true.','Bring an adult: with_adult = True'],
    need:[[/age\s*=\s*12\b/,'Leave the age at 12.'],[/if\s+age\s*>=\s*14\s+or\s+with_adult\s*:/,'Leave the rule on line 3 as it was.']], tests:[{want:'Drive'}],
    answer:`age = 12\nwith_adult = True\nif age >= 14 or with_adult:\n    print("Drive")\nelse:\n    print("Passenger seat")` },
  { type:'predict', title:'Wet and wild',
    learn:`<p>Work out <code>not</code> first, then <code>and</code>, then <code>or</code>.</p>`,
    code:`wet = True\nbusy = False\nprint(wet and not busy)`, options:['True','False','wet','An error'], right:0, why:'not busy is True. So this is True and True, which is True.' },
  { type:'code', title:'Red or blue',
    learn:`<p>We say "if it's red or blue". Python needs a full question on each side of the <code>or</code>.</p>`,
    task:`Red and blue cars go left. Every other colour goes right. At the moment everybody goes left. Fix it.`,
    start:`colour = input("Car colour? ")\nif colour == "red" or "blue":\n    print("Go left")\nelse:\n    print("Go right")`, hints:['Python reads "blue" on its own as true, because it is not an empty string.','if colour == "red" or colour == "blue":'],
    tests:[{in:['red'],want:'Go left'},{in:['blue'],want:'Go left'},{in:['green'],want:'Go right'}],
    answer:`colour = input("Car colour? ")\nif colour == "red" or colour == "blue":\n    print("Go left")\nelse:\n    print("Go right")` },
  { type:'code', title:'Not too short, not too tall',
    learn:`<p>To check a number is in a range you need two tests joined with <code>and</code>.</p>`,
    task:`Ask for a height in cm. From 120 to 195, including both, print <code>Drive</code>. Otherwise print <code>Sorry</code>.`,
    start:`height = int(input("Height in cm? "))\n`, hints:['Use >= for the bottom of the range and <= for the top.'],
    tests:[{in:['119'],want:'Sorry'},{in:['120'],want:'Drive'},{in:['195'],want:'Drive'},{in:['196'],want:'Sorry'}],
    answer:`height = int(input("Height in cm? "))\nif height >= 120 and height <= 195:\n    print("Drive")\nelse:\n    print("Sorry")` },
  { type:'code', title:'Wristband rules',
    learn:`<p>You can put one <code>if</code> inside another. That is called <b>nesting</b>. You can often do the same job with <code>elif</code>.</p>`,
    task:`Ask for an age, then ask "Wristband?" (yes or no). Print one line:<ul><li>under 8: <code>Too young</code>, wristband or not</li><li>8 or over with a wristband: <code>Free ride</code></li><li>8 or over without: <code>Pay £4</code></li></ul>`,
    start:``, hints:['Deal with under 8 first. Then you can forget about age.','if age < 8: … elif band == "yes": … else: …'],
    tests:[{in:['7','yes'],want:'Too young'},{in:['7','no'],want:'Too young'},{in:['8','yes'],want:'Free ride'},{in:['15','no'],want:'Pay £4'}],
    answer:`age = int(input("Age? "))\nband = input("Wristband? ")\nif age < 8:\n    print("Too young")\nelif band == "yes":\n    print("Free ride")\nelse:\n    print("Pay £4")` },
]},
{ id:'ducks', far:true, name:'Hook a duck', topic:'Random numbers and bad input', hue:'#0e7490', tasks:[
  { type:'code', title:'More ducks',
    learn:`<p><code>import</code> fetches extra tools. <code>random.randint(1, 6)</code> picks a whole number from 1 to 6, and unlike <code>range</code> it <b>can</b> pick the last one.</p>`,
    task:`There are now 20 ducks. Change the program so it can hook any of them. Run it a few times.`,
    start:`import random\nduck = random.randint(1, 6)\nprint("You hooked duck", duck)`, hints:['The second number in the brackets is the biggest it can pick.'],
    need:[[/randint\s*\(\s*1\s*,\s*20\s*\)/,'Pick from 1 to 20 with randint.']], check:l=>/^You hooked duck \d+$/.test(l[0]||'')?true:'It should still say "You hooked duck" and a number.',
    answer:`import random\nduck = random.randint(1, 20)\nprint("You hooked duck", duck)` },
  { type:'predict', title:'Try, try again',
    learn:`<p>Python runs the <code>try</code> lines. If one of them crashes, it jumps straight to <code>except</code> and carries on.</p>`,
    code:`try:\n    ducks = int("ten")\n    print("Thanks")\nexcept ValueError:\n    print("Numbers only")\nprint("Bye")`, options:['Thanks Bye','Numbers only','Numbers only Bye','An error'], right:2, note:'Each message is on its own line. We have squashed them on to one line here.',
    why:'int("ten") crashes, so Thanks is skipped. The except catches it, then the program carries on to Bye.' },
  { type:'arrange', title:'No cheating',
    learn:`<p><b>Validation</b> means checking that an input makes sense before you use it. A <code>while</code> loop can keep asking until it does.</p>`,
    task:`Players can hook 1 to 5 ducks. Build a program that keeps asking until the number is allowed. One line is a decoy.`,
    lines:['ducks = int(input("How many? "))','while ducks < 1 or ducks > 5:','    print("Pick 1 to 5")','    ducks = int(input("How many? "))','print("Hooked", ducks)'], decoys:['while ducks > 1 or ducks < 5:'],
    hints:['The loop should run while the number is wrong.','Which numbers are wrong? Those below 1, and those above 5.'], tests:[{in:['9','0','3'],want:'Pick 1 to 5\nPick 1 to 5\nHooked 3'},{in:['5'],want:'Hooked 5'}] },
  { type:'code', title:'Prize picker',
    learn:`<p><code>random.choice(my_list)</code> picks one item from a list.</p>`,
    task:`Print 3 random prizes from the list, one per line. Repeats are fine.`,
    start:`import random\nprizes = ["duck", "whistle", "yo-yo", "sticker"]\n`, hints:['Put the choice inside a loop, so it picks again each time.','print(random.choice(prizes))'],
    need:[[/random\s*\./,'Use random to pick the prizes.']], check:l=>l.length===3&&l.every(x=>['duck','whistle','yo-yo','sticker'].includes(x))?true:'It should print exactly 3 lines, each one a prize from the list.',
    answer:`import random\nprizes = ["duck", "whistle", "yo-yo", "sticker"]\nfor i in range(3):\n    print(random.choice(prizes))` },
  { type:'code', title:'Crash-proof',
    learn:`<p>People type all sorts. A <b>robust</b> program doesn't fall over when they do.</p>`,
    task:`Keep asking for a number until someone types a whole one. Print <code>Not a number</code> after each bad try, then <code>Thanks</code> once it works. It must never crash.`,
    start:`number = None\nwhile number == None:\n    number = int(input("Number? "))\nprint("Thanks")`, hints:['Put the int(input()) line inside a try, with an except ValueError: under it.','If int() crashes, number stays as None, so the loop goes round again.'],
    tests:[{in:['x','2.5','7'],want:'Not a number\nNot a number\nThanks'},{in:['4'],want:'Thanks'}],
    answer:`number = None\nwhile number == None:\n    try:\n        number = int(input("Number? "))\n    except ValueError:\n        print("Not a number")\nprint("Thanks")` },
]},
{ id:'lost', far:true, name:'Lost property', topic:'Dictionaries', hue:'#4d7c0f', tasks:[
  { type:'code', title:'Hand in a scarf',
    learn:`<p>A <b>dictionary</b> stores pairs: a <b>key</b> and its <b>value</b>. You look things up by key, not by position.</p>`,
    task:`Four scarves have been handed in. Add <code>scarf</code> to the dictionary with the value 4, after the shoe.`,
    start:`items = {"umbrella": 3, "hat": 5}\nitems["shoe"] = 1\n\nfor item in items:\n    print(item, items[item])`, hints:['Line 2 adds a new pair. Copy how it works.'],
    tests:[{want:'umbrella 3\nhat 5\nshoe 1\nscarf 4'}],
    answer:`items = {"umbrella": 3, "hat": 5}\nitems["shoe"] = 1\nitems["scarf"] = 4\n\nfor item in items:\n    print(item, items[item])` },
  { type:'predict', title:'More hats',
    learn:`<p>If a key already exists, storing to it replaces the old value.</p>`,
    code:`stock = {"hat": 2, "glove": 7}\nstock["hat"] = stock["hat"] + 3\nprint(stock["hat"])`, options:['2','3','5','23'], right:2, why:'It looks up the 2, adds 3, and stores 5 back under the same key.' },
  { type:'code', title:'Never heard of it',
    learn:`<p>Look up a key that isn't there and you get a <b>KeyError</b>. Check first with <code>in</code>: <code>if "hat" in items:</code></p>`,
    task:`Run this and ask for a <code>kite</code>. Fix it so that it prints <code>0</code> for anything that hasn't been handed in.`,
    start:`items = {"umbrella": 3, "hat": 5}\nwanted = input("What did you lose? ")\nprint(items[wanted])`, hints:['Use if wanted in items: and an else.'],
    tests:[{in:['hat'],want:'5'},{in:['kite'],want:'0'}],
    answer:`items = {"umbrella": 3, "hat": 5}\nwanted = input("What did you lose? ")\nif wanted in items:\n    print(items[wanted])\nelse:\n    print(0)` },
  { type:'code', title:'Collection fee',
    learn:`<p>A dictionary makes a tidy price list, and it saves a long chain of <code>elif</code>.</p>`,
    task:`Ask for two items. Look up both fees and print the total. For a hat and a phone:<pre>Total: £7</pre>`,
    start:`fees = {"hat": 2, "phone": 5, "umbrella": 3}\n`, hints:['Ask for the items with two inputs. They are strings, just like the keys.','fees[first] + fees[second]'],
    need:[[/fees\s*(\[|\.get)/,'Look the fees up in the dictionary.']], tests:[{in:['hat','phone'],want:'Total: £7'},{in:['umbrella','umbrella'],want:'Total: £6'}],
    answer:`fees = {"hat": 2, "phone": 5, "umbrella": 3}\nfirst = input("First item? ")\nsecond = input("Second item? ")\nprint(f"Total: £{fees[first] + fees[second]}")` },
  { type:'code', title:'Count the votes',
    learn:`<p>Counting is a classic use for a dictionary. The key is the thing, and the value is how many you've seen.</p>`,
    task:`Count the votes for the best ride. Print each ride and its total, in the order they first appear:<pre>wheel 3\nwaltzers 2\nghost 1</pre>`,
    start:`votes = ["wheel", "waltzers", "wheel", "ghost", "waltzers", "wheel"]\ncounts = {}\n`, hints:['For each vote: if it is already in counts, add 1. Otherwise set it to 1.','Use a second loop afterwards to print each ride with counts[ride].'],
    need:[[/counts\s*\[/,'Store the totals in the counts dictionary.'],[/\bfor\b/,'Use a loop to go through the votes.']], tests:[{want:'wheel 3\nwaltzers 2\nghost 1'}],
    answer:`votes = ["wheel", "waltzers", "wheel", "ghost", "waltzers", "wheel"]\ncounts = {}\nfor vote in votes:\n    if vote in counts:\n        counts[vote] = counts[vote] + 1\n    else:\n        counts[vote] = 1\nfor ride in counts:\n    print(ride, counts[ride])` },
]},
{ id:'golf', far:true, name:'Crazy golf', topic:'2D lists', hue:'#15803d', tasks:[
  { type:'code', title:'Read the scorecard',
    learn:`<p>A <b>2D list</b> is a list of lists, like a table. The first index picks the row and the second picks the column.</p>`,
    task:`Each row is a player and each column is a hole. Print the <b>second</b> player's score on the <b>third</b> hole.`,
    start:`scores = [[3, 4, 2],\n          [5, 2, 6]]\nprint(scores[0][1])`, hints:['Counting starts at 0, so the second row is 1.','The third column is index 2.'],
    need:[[/scores\s*\[\s*-?1\s*\]\s*\[\s*(2|-1)\s*\]/,'Read it from the list with two indexes: scores[row][column].']], tests:[{want:'6'}],
    answer:`scores = [[3, 4, 2],\n          [5, 2, 6]]\nprint(scores[1][2])` },
  { type:'predict', title:'Loops in loops',
    learn:`<p>A loop inside a loop runs all the way through, every time the outer one goes round.</p>`,
    code:`count = 0\nfor player in range(2):\n    for hole in range(3):\n        count = count + 1\nprint(count)`, options:['2','3','5','6'], right:3, why:'The inner loop runs 3 times for each of the 2 players. 2 × 3 is 6.' },
  { type:'code', title:'Running total trouble',
    learn:`<p><code>for player in scores:</code> gives you one whole row at a time.</p>`,
    task:`This should print each player's own total, 9 then 10. The second one is wrong. Fix it.`,
    start:`scores = [[3, 4, 2], [5, 2, 3]]\ntotal = 0\nfor player in scores:\n    for hole in player:\n        total = total + hole\n    print(total)`, hints:['The second player starts with the first player\'s score. When should total go back to 0?','Move total = 0 inside the first loop, above the second one.'],
    need:[[/\bfor\b/,'Keep the loops.']], tests:[{want:'9\n10'}],
    answer:`scores = [[3, 4, 2], [5, 2, 3]]\nfor player in scores:\n    total = 0\n    for hole in player:\n        total = total + hole\n    print(total)` },
  { type:'code', title:'Leaderboard',
    learn:`<p>Two lists can line up. <code>names[0]</code> goes with <code>scores[0]</code>, and so on. <code>sum()</code> adds up a list for you.</p>`,
    task:`Print each player's name and total:<pre>Zara: 9\nOwen: 10\nMei: 7</pre>`,
    start:`names = ["Zara", "Owen", "Mei"]\nscores = [[3, 4, 2], [5, 2, 3], [2, 2, 3]]\n`, hints:['Loop over the positions: for i in range(3):','print(f"{names[i]}: {sum(scores[i])}")'],
    need:[[/\bfor\b/,'Use a loop, so it would work for any number of players.']], tests:[{want:'Zara: 9\nOwen: 10\nMei: 7'}],
    answer:`names = ["Zara", "Owen", "Mei"]\nscores = [[3, 4, 2], [5, 2, 3], [2, 2, 3]]\nfor i in range(3):\n    print(f"{names[i]}: {sum(scores[i])}")` },
  { type:'code', title:'Hole in one',
    learn:`<p>When you need to know <em>where</em> something is, loop over the index numbers rather than the items.</p>`,
    task:`Find every score of 1. Print its row and column, then how many there were:<pre>Player 0, hole 2\nPlayer 2, hole 0\nTotal: 2</pre>`,
    start:`scores = [[3, 4, 1], [5, 2, 3], [1, 2, 3]]\n`, hints:['You need two loops, one for the player and one for the hole, both using range(3).','Inside them, test if scores[player][hole] == 1:'],
    need:[[/\bfor\b[\s\S]*\bfor\b/,'Use one loop inside another.'],[/\bif\b/,'Use an if to test each score.']], tests:[{want:'Player 0, hole 2\nPlayer 2, hole 0\nTotal: 2'}],
    answer:`scores = [[3, 4, 1], [5, 2, 3], [1, 2, 3]]\ntotal = 0\nfor player in range(3):\n    for hole in range(3):\n        if scores[player][hole] == 1:\n            print(f"Player {player}, hole {hole}")\n            total = total + 1\nprint(f"Total: {total}")` },
]},
{ id:'dig', far:true, name:'Treasure dig', topic:'Searching', hue:'#a16207', tasks:[
  { type:'code', title:'Dig along the beach',
    learn:`<p>A <b>linear search</b> checks each item in turn until it finds the right one. It works on any list, sorted or not.</p>`,
    task:`Search for the <code>ring</code> instead.`,
    start:`beach = ["shell", "coin", "boot", "ring"]\ntarget = "coin"\nfor i in range(len(beach)):\n    if beach[i] == target:\n        print("Found at", i)`, hints:['Only the target needs to change.'],
    need:[[/\bfor\b/,'Keep the search loop and change the target.']], tests:[{want:'Found at 3'}],
    answer:`beach = ["shell", "coin", "boot", "ring"]\ntarget = "ring"\nfor i in range(len(beach)):\n    if beach[i] == target:\n        print("Found at", i)` },
  { type:'predict', title:'Start in the middle',
    learn:`<p>A <b>binary search</b> looks at the middle of a <b>sorted</b> list, then throws away the half that can't be right.</p>`,
    code:`depths = [2, 5, 8, 12, 16, 23, 38, 56, 72]\nlow = 0\nhigh = 8\nmid = (low + high) // 2\nprint(depths[mid])`, options:['4','12','16','23'], right:2, why:'mid is 4, and index 4 is the fifth item, 16. If you were looking for 38 you could now ignore everything up to 16.' },
  { type:'code', title:'Giving up too soon',
    learn:`<p>You only know something is missing once you've checked everywhere.</p>`,
    task:`Search for <code>ring</code> and this says Not found three times first. Fix it so it prints <code>Found</code> or <code>Not found</code> just once.`,
    start:`beach = ["shell", "coin", "boot", "ring"]\ntarget = input("Look for? ")\nfor thing in beach:\n    if thing == target:\n        print("Found")\n    else:\n        print("Not found")`, hints:['Start with found = False, and set it to True inside the if.','Decide what to print after the loop has finished.'],
    tests:[{in:['ring'],want:'Found'},{in:['kite'],want:'Not found'},{in:['shell'],want:'Found'}],
    answer:`beach = ["shell", "coin", "boot", "ring"]\ntarget = input("Look for? ")\nfound = False\nfor thing in beach:\n    if thing == target:\n        found = True\nif found:\n    print("Found")\nelse:\n    print("Not found")` },
  { type:'code', title:'Your own search',
    learn:`<p><code>return</code> ends a function at once, even in the middle of a loop. That is handy when you've found what you want.</p>`,
    task:`Write <code>find(items, target)</code>. Return the index of the target, or <code>-1</code> if it isn't there. Do the search yourself, without <code>.index()</code>.`,
    start:`def find(items, target):\n    # your code here\n    return None\n\nprint(find(["shell", "coin", "boot"], "coin"))`, hints:['Loop with for i in range(len(items)): and return i when it matches.','return -1 goes after the loop, with only one indent.'],
    need:[[/^(?![\s\S]*\.index\s*\()/,'The question says not to use .index().'],[/\bfor\b|\bwhile\b/,'Use a loop to check each item.']],
    tests:[{after:'print(find(["shell", "coin", "boot"], "coin"))',want:'1'},{after:'print(find(["shell", "coin", "boot"], "kite"))',want:'-1'},{after:'print(find([4, 9, 7, 3], 3))',want:'3'},{after:'print(find([], 3))',want:'-1'}],
    answer:`def find(items, target):\n    for i in range(len(items)):\n        if items[i] == target:\n            return i\n    return -1\n\nprint(find(["shell", "coin", "boot"], "coin"))` },
  { type:'code', title:'Write a binary search',
    learn:`<p>This is one of the toughest jobs on the pier. Keep two markers, <code>low</code> and <code>high</code>, around the part you still need to search.</p>`,
    task:`Finish the function so it does a binary search. Return the index of the target, or <code>-1</code> if it isn't there. The list is always sorted.`,
    start:`def binary_search(items, target):\n    low = 0\n    high = len(items) - 1\n    while low <= high:\n        mid = (low + high) // 2\n        # 1. Found it? Return mid\n        # 2. Too small? Move low\n        # 3. Too big? Move high\n        return None\n    return -1\n\nprint(binary_search([2, 5, 8, 12, 16], 12))`, hints:['If items[mid] == target, return mid. Take out the return None line.','If items[mid] < target, set low = mid + 1. Otherwise set high = mid - 1.'],
    need:[[/^(?![\s\S]*\.index\s*\()/,'Do the search yourself, without .index().'],[/\/\/\s*2/,'Look at the middle item each time, using // 2.'],[/\bwhile\b/,'Keep the while loop.']],
    tests:[{after:'print(binary_search([2, 5, 8, 12, 16], 12))',want:'3'},{after:'print(binary_search([2, 5, 8, 12, 16], 2))',want:'0'},{after:'print(binary_search([2, 5, 8, 12, 16], 16))',want:'4'},{after:'print(binary_search([2, 5, 8, 12], 9))',want:'-1'}],
    answer:`def binary_search(items, target):\n    low = 0\n    high = len(items) - 1\n    while low <= high:\n        mid = (low + high) // 2\n        if items[mid] == target:\n            return mid\n        elif items[mid] < target:\n            low = mid + 1\n        else:\n            high = mid - 1\n    return -1\n\nprint(binary_search([2, 5, 8, 12, 16], 12))` },
]},
{ id:'derby', far:true, name:'Donkey derby', topic:'Sorting', hue:'#9f1239', tasks:[
  { type:'code', title:'Slowest first',
    learn:`<p><code>.sort()</code> puts a list in order, smallest first. <code>.sort(reverse=True)</code> puts the biggest first.</p>`,
    task:`Change the program so the slowest time, the biggest number, comes first.`,
    start:`times = [52, 47, 60, 55]\ntimes.sort()\nprint(times)`, hints:['Something needs to go inside the brackets of sort().'],
    need:[[/sort(ed)?\s*\(|\.reverse\s*\(/,'Let Python do the sorting.']], tests:[{want:'[60, 55, 52, 47]'}],
    answer:`times = [52, 47, 60, 55]\ntimes.sort(reverse=True)\nprint(times)` },
  { type:'predict', title:'One pass',
    learn:`<p>A <b>bubble sort</b> compares neighbours and swaps them if they're in the wrong order. Python can swap two values in one line.</p>`,
    code:`a = [5, 2, 4, 1]\nfor i in range(3):\n    if a[i] > a[i + 1]:\n        a[i], a[i + 1] = a[i + 1], a[i]\nprint(a)`, options:['[1, 2, 4, 5]','[2, 4, 1, 5]','[2, 5, 4, 1]','[5, 4, 2, 1]'], right:1,
    why:'The 5 swaps with 2, then 4, then 1. After one pass the biggest number is at the end, but the rest still needs work.' },
  { type:'arrange', title:'Swap lanes',
    learn:`<p>If you write <code>a = b</code>, the old value of <code>a</code> is lost. Keep a copy somewhere first. Exam questions often call it <code>temp</code>.</p>`,
    task:`Swap the two donkeys, so the program prints <code>Dusty Biscuit</code>. One line is a decoy.`,
    lines:['a = "Biscuit"','b = "Dusty"','temp = a','a = b','b = temp','print(a, b)'], decoys:['b = a'],
    hints:['Save a in temp before you change it.','Once a holds the value of b, put temp into b.'], tests:[{want:'Dusty Biscuit'}] },
  { type:'code', title:'Podium places',
    learn:`<p>Sort a list and the winners are at the front.</p>`,
    task:`Ask for 5 race times as whole numbers. Print the fastest three with their places. For 52, 47, 60, 55, 44:<pre>1: 44\n2: 47\n3: 52</pre>`,
    start:`times = []\n`, hints:['Loop 5 times, using times.append(int(input("Time? "))).','Sort the list. Then for i in range(3): print(f"{i + 1}: {times[i]}")'],
    need:[[/\bfor\b|\bwhile\b/,'Use a loop to collect the times.']], tests:[{in:['52','47','60','55','44'],want:'1: 44\n2: 47\n3: 52'},{in:['9','100','30','8','20'],want:'1: 8\n2: 9\n3: 20'}],
    answer:`times = []\nfor i in range(5):\n    times.append(int(input("Time? ")))\ntimes.sort()\nfor i in range(3):\n    print(f"{i + 1}: {times[i]}")` },
  { type:'code', title:'Write a bubble sort',
    learn:`<p>One pass moves the biggest number to the end. Do enough passes and the whole list is sorted. That means a loop inside a loop.</p>`,
    task:`Write <code>bubble_sort(items)</code>. It should sort the list, smallest first, and return it. No <code>sort()</code> or <code>sorted()</code>.`,
    start:`def bubble_sort(items):\n    # your code here\n    return items\n\nprint(bubble_sort([5, 2, 4, 1]))`, hints:['Outer loop: for p in range(len(items)): and inner loop: for i in range(len(items) - 1):','Inside both, swap items[i] and items[i + 1] if the first is bigger.'],
    need:[[/^(?![\s\S]*(\bsorted|\.sort)\s*\()/,'The question says not to use sort() or sorted().'],[/\b(for|while)\b[\s\S]*\b(for|while)\b/,'You need a loop inside a loop.']],
    tests:[{after:'print(bubble_sort([5, 2, 4, 1]))',want:'[1, 2, 4, 5]'},{after:'print(bubble_sort([9, 8, 7, 6, 5, 4]))',want:'[4, 5, 6, 7, 8, 9]'},{after:'print(bubble_sort([3, 1, 3]))',want:'[1, 3, 3]'}],
    answer:`def bubble_sort(items):\n    for p in range(len(items)):\n        for i in range(len(items) - 1):\n            if items[i] > items[i + 1]:\n                items[i], items[i + 1] = items[i + 1], items[i]\n    return items\n\nprint(bubble_sort([5, 2, 4, 1]))` },
]},
{ id:'bottle', far:true, name:'Bottle post', topic:'Reading and writing files', hue:'#1d4ed8', tasks:[
  { type:'code', title:'Message in a bottle',
    learn:`<p>Variables vanish when a program ends. A <b>file</b> keeps things. Open it with <code>"w"</code> to write. <code>\\n</code> ends each line.</p><p>Files here are pretend ones. They live inside this page and start afresh each time you press Run.</p>`,
    task:`Add a second line to the file that says <code>Send chips</code>.`,
    start:`with open("note.txt", "w") as file:\n    file.write("Help!\\n")\nprint("Message sent")`, hints:['Add another file.write line, indented under the first.','Finish the string with \\n, like the first one.'],
    tests:[{want:'Message sent',wantFile:{'note.txt':'Help!\nSend chips\n'}}],
    answer:`with open("note.txt", "w") as file:\n    file.write("Help!\\n")\n    file.write("Send chips\\n")\nprint("Message sent")` },
  { type:'predict', title:'Second message',
    learn:`<p>Opening a file with <code>"w"</code> always starts with a blank page. <code>"r"</code> is for reading.</p>`,
    code:`with open("note.txt", "w") as file:\n    file.write("Ahoy")\nwith open("note.txt", "w") as file:\n    file.write("Bye")\nwith open("note.txt", "r") as file:\n    print(file.read())`, options:['Ahoy','Bye','AhoyBye','Ahoy Bye'], right:1, why:'The second "w" wiped out Ahoy before it wrote Bye.' },
  { type:'code', title:'The vanishing diary',
    learn:`<p>To keep what is already there and add to the end, open the file with <code>"a"</code>, for <b>append</b>.</p>`,
    task:`The diary already has Monday and Tuesday in it. This program wipes them out. Fix it so Wednesday is added at the end.`, files:{'diary.txt':'Monday: rain\nTuesday: more rain\n'},
    start:`with open("diary.txt", "w") as file:\n    file.write("Wednesday: sun!\\n")`, hints:['Only one letter needs to change.'],
    tests:[{wantFile:{'diary.txt':'Monday: rain\nTuesday: more rain\nWednesday: sun!\n'}}],
    answer:`with open("diary.txt", "a") as file:\n    file.write("Wednesday: sun!\\n")` },
  { type:'code', title:'Add up the takings',
    learn:`<p><code>for line in file:</code> reads one line at a time. Each line is a string, so use <code>int()</code> if you want a number.</p>`,
    task:`Read the numbers in <code>takings.txt</code> and print their total. We'll test it with other files too.<pre>Total: 49</pre>`, files:{'takings.txt':'12\n7\n30\n'},
    start:`total = 0\nwith open("takings.txt", "r") as file:\n`, hints:['Inside the with, loop through the lines and add int(line) to the total.','Print the total at the end, with no indent.'],
    need:[[/open\s*\(/,'Read the numbers from the file.']], tests:[{want:'Total: 49'},{files:{'takings.txt':'5\n5\n100\n1\n'},want:'Total: 111'}],
    answer:`total = 0\nwith open("takings.txt", "r") as file:\n    for line in file:\n        total = total + int(line)\nprint(f"Total: {total}")` },
  { type:'code', title:'High scorers',
    learn:`<p><code>.strip()</code> removes the new line from the end. <code>.split(",")</code> cuts a string into a list at each comma. So <code>"Zara,42".split(",")</code> gives <code>["Zara", "42"]</code>.</p>`,
    task:`Each line of <code>scores.txt</code> has a name and a score. Print the names of everyone who scored <b>40 or more</b>. For this file that is Zara and Mei.`, files:{'scores.txt':'Zara,42\nOwen,31\nMei,40\n'},
    start:``, hints:['For each line: parts = line.strip().split(",")','The name is parts[0]. The score is int(parts[1]).'],
    need:[[/open\s*\(/,'Read the scores from the file.']], tests:[{want:'Zara\nMei'},{files:{'scores.txt':'Ali,9\nBea,100\nCal,39\nDot,55\n'},want:'Bea\nDot'}],
    answer:`with open("scores.txt", "r") as file:\n    for line in file:\n        parts = line.strip().split(",")\n        if int(parts[1]) >= 40:\n            print(parts[0])` },
]});

/* Slot in before the blank page, so it stays last. */
SKETCHES.splice(-1, 0,
{ name:'Hangman', code:`import random

words = ["seagull", "lighthouse", "sandcastle", "dodgems", "crab"]
word = random.choice(words)
guessed = []
lives = 6
won = False

while lives > 0 and not won:
    shown = ""
    won = True
    for letter in word:
        if letter in guessed:
            shown = shown + letter + " "
        else:
            shown = shown + "_ "
            won = False
    print(shown)

    if not won:
        guess = input(f"{lives} lives. Letter? ").lower()
        if guess in guessed:
            print("You've had that one")
        elif len(guess) != 1:
            print("One letter at a time")
        else:
            guessed.append(guess)
            if guess not in word:
                lives = lives - 1

if won:
    print("You got it!")
else:
    print(f"Out of lives. It was {word}")
` },
{ name:'Haunted pier adventure', code:`# Each room is a dictionary. Try adding your own!
rooms = {
    "gate": {"text": "Fog rolls in. The pier gate creaks.", "north": "arcade"},
    "arcade": {"text": "One machine is playing by itself.", "south": "gate", "east": "ghost train", "north": "lighthouse"},
    "ghost train": {"text": "A cold hand taps your shoulder.", "west": "arcade"},
    "lighthouse": {"text": "You light the lamp. The fog clears. You win!"},
}

here = "gate"
while here != "lighthouse":
    room = rooms[here]
    print(room["text"])
    exits = []
    for way in ["north", "south", "east", "west"]:
        if way in room:
            exits.append(way)
    go = input(f"Go {' or '.join(exits)}? ").lower()
    if go in exits:
        here = room[go]
    else:
        print("You can't go that way.")

print(rooms[here]["text"])
` },
{ name:'Secret code machine', code:`# A Caesar cipher: every letter moves along the alphabet
message = input("Message? ").lower()
shift = int(input("Shift by how many? "))
secret = ""

for letter in message:
    if letter.isalpha():
        place = ord(letter) - 97
        place = (place + shift) % 26
        secret = secret + chr(place + 97)
    else:
        secret = secret + letter

print(secret)
print("To read it, run this again with a shift of", 26 - shift % 26)
` },
{ name:'Quiz maker', code:`# Swap in your own questions
quiz = [
    ["What does len() do to a list?", "counts it"],
    ["What is 7 % 3?", "1"],
    ["Which index is the first item?", "0"],
]
score = 0

for question, answer in quiz:
    reply = input(question + " ").strip().lower()
    if reply == answer:
        print("Yes!")
        score = score + 1
    else:
        print("The answer was:", answer)

print(f"You scored {score} out of {len(quiz)}")
` },
{ name:'Starfish', code:`import turtle

pen = turtle.Turtle()
pen.speed(0)
pen.pensize(3)

def star(size, colour):
    pen.color("saddlebrown", colour)
    pen.begin_fill()
    for point in range(5):
        pen.forward(size)
        pen.right(144)
        pen.forward(size)
        pen.left(72)
    pen.end_fill()

spots = [[-120, 60, 40, "orange"], [20, 90, 55, "coral"], [-60, -70, 65, "gold"], [90, -90, 35, "hotpink"]]

for x, y, size, colour in spots:
    pen.penup()
    pen.goto(x, y)
    pen.pendown()
    star(size, colour)

pen.hideturtle()
` });

PRIZES.push(
{ id:'bow', name:'Bow tie', cost:50, slot:'neck' },
{ id:'topper', name:'Top hat', cost:60, slot:'head' },
{ id:'goggles', name:'Swimming goggles', cost:70, slot:'eyes' },
{ id:'phones', name:'Headphones', cost:90, slot:'head' },
{ id:'pirate', name:'Pirate hat', cost:100, slot:'head' },
{ id:'ring', name:'Rubber ring', cost:110, slot:'neck' });

/* The cheat sheet: heading, code, a short note. */
const CHEATS = [
['Print and join', `print("Hello")\nprint("Total:", 5)\nprint(f"Hi {name}")\nprint("one\\ntwo")`, 'An f-string drops variables into text. \\n starts a new line.'],
['Input and types', `name = input("Name? ")\nage = int(input("Age? "))\nprice = float("2.50")\ntext = str(42)`, 'input() always gives a string.'],
['Maths', `7 + 2    # 9\n7 / 2    # 3.5\n7 // 2   # 3, whole part\n7 % 2    # 1, remainder\n7 ** 2   # 49, power\nround(3.14159, 2)  # 3.14`, ''],
['Decisions', `if score >= 70:\n    print("Gold")\nelif score >= 40:\n    print("Silver")\nelse:\n    print("Try again")`, 'Compare with == != < > <= >=. Join tests with and, or, not.'],
['For loops', `for i in range(5):       # 0 to 4\nfor i in range(1, 6):    # 1 to 5\nfor i in range(0, 10, 2): # 0 2 4 6 8\nfor item in my_list:`, 'Use for when you know how many times.'],
['While loops', `guess = ""\nwhile guess != "boo":\n    guess = input("Password? ")`, 'Use while when you don\'t know how many times. Make sure the test can become false.'],
['Lists', `prizes = ["teddy", "alien"]\nprizes[0]            # first\nprizes[-1]           # last\nprizes.append("duck")\nprizes.remove("teddy")\nlen(prizes)\n"duck" in prizes     # True`, ''],
['2D lists', `grid = [[1, 2], [3, 4]]\ngrid[1][0]   # row 1, column 0\nfor row in grid:\n    for item in row:\n        print(item)`, ''],
['Functions', `def area(width, height):\n    return width * height\n\nprint(area(3, 4))`, 'return hands back an answer. print only shows it.'],
['Strings', `word = "pier"\nlen(word)       # 4\nword[0]         # "p"\nword[0:2]       # "pi"\nword.upper()    # "PIER"\nword.lower()\nord("a")        # 97\nchr(97)         # "a"`, ''],
['Dictionaries', `ages = {"Zara": 14}\nages["Owen"] = 15\nages["Zara"]        # 14\n"Mei" in ages       # False\nfor name in ages:\n    print(name, ages[name])`, ''],
['Random', `import random\nrandom.randint(1, 6)   # 1 to 6\nrandom.choice(prizes)`, ''],
['Catch bad input', `try:\n    age = int(input("Age? "))\nexcept ValueError:\n    print("Numbers only")`, ''],
['Files', `with open("a.txt", "r") as file:\n    for line in file:\n        print(line.strip())\n\nwith open("a.txt", "w") as file:\n    file.write("Hello\\n")`, '"r" reads, "w" starts afresh, "a" adds to the end.'],
['Sort', `times.sort()\ntimes.sort(reverse=True)\n# swap two values\na, b = b, a`, ''],
['Common errors', `SyntaxError      # missing : ( ) or "\nIndentationError # check the spaces\nNameError        # spelling, or not made yet\nTypeError        # mixing text and numbers\nIndexError       # past the end of the list\nKeyError         # not in the dictionary\nValueError       # int("ten")`, ''],
];
