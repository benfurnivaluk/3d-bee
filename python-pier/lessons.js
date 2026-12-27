/* All the teaching content. Each stall has five tasks: try (change
   working code), predict, fix or arrange, make, then an exam-style one.
   The fifth tasks and the harder stalls are in lessons-more.js.

   Checking a code task:
     tests: [{in: [answers typed at input()], want: "exact output", after: "extra code to run"}]
     check: (lines, src) => true or a message, for open-ended tasks
     need:  [[regex, message]] things the code itself must contain
   Every task needs an `answer`; tests/check.mjs runs them all. */
const STALLS = [
{ id:'rock', name:'Rock shop', topic:'Printing and strings', hue:'#e8316b', scene:'#58bfdf',
  gist:'Make Python say something.',
  tasks:[
  { type:'code', title:'Put your town on the rock',
    learn:`<p><code>print()</code> shows something on the screen. Text goes inside speech marks, and programmers call it a <b>string</b>.</p>`,
    task:`Press <b>Run</b> to see the rock get its lettering. Then change the program so the rock says a different place.`,
    start:`print("Blackpool")`,
    hints:['Only change the letters between the speech marks.','For a town called Whitby you would write print("Whitby").'],
    check:l=>!l[0]?'The rock is blank. Print the name of a place.':/^blackpool$/i.test(l[0])?'It still says Blackpool. Swap in a different place, then check again.':true,
    answer:`print("Whitby")` },
  { type:'predict', title:'Sticky strings',
    learn:`<p>A <code>+</code> between two strings joins them, end to end.</p>`,
    code:`print("ice" + "cream")`, options:['ice cream','icecream','ice + cream','An error'], right:1,
    why:'Python joins exactly what you give it. There was no space in either string, so there is no space in the answer.' },
  { type:'code', title:'The broken sign',
    learn:`<p>Python is fussy about spelling, capitals and punctuation. When something is off, it stops and names the line where it got stuck.</p>`,
    task:`This sign has two mistakes. Find them so it prints both lines.`,
    start:`print("Fresh rock today)\nPrint("Only £1.50 a stick")`,
    hints:['Every string needs speech marks at both ends.','print always has a small p.'],
    tests:[{want:'Fresh rock today\nOnly £1.50 a stick'}],
    answer:`print("Fresh rock today")\nprint("Only £1.50 a stick")` },
  { type:'code', title:'Sale sign',
    learn:`<p>You can repeat a string with <code>*</code>. <code>"Ha" * 3</code> gives <code>HaHaHa</code>.</p>`,
    task:`Print this three-line sign. There are 10 stars in each row.<pre>**********\nSALE TODAY\n**********</pre>`,
    start:`# Write your sign here\n`,
    hints:['You need three print lines, one for each line of the sign.','print("*" * 10) makes a whole row of stars.'],
    tests:[{want:'**********\nSALE TODAY\n**********'}],
    answer:`print("*" * 10)\nprint("SALE TODAY")\nprint("*" * 10)` },
  ]},
{ id:'tickets', name:'Ticket booth', topic:'Variables and input', hue:'#1479b8',
  gist:'Remember things and ask questions.',
  tasks:[
  { type:'code', title:'Swap the ride',
    learn:`<p>A <b>variable</b> is a name for something you want Python to remember. <code>=</code> puts a value into it.</p><p>Put an <code>f</code> before a string and you can drop variables into it with <code>{ }</code>.</p>`,
    task:`Change which ride the ticket is for. Leave the <code>print</code> line alone.`,
    start:`name = "Sam"\nride = "Waltzers"\nprint(f"Admit {name} to the {ride}")`,
    hints:['Look at line 2. That is where ride gets its value.','Try ride = "Dodgems".'],
    need:[[/\{ride\}/,'Leave the print line as it was, with {ride} in it. Change the variable instead.']],
    check:l=>!/^Admit .+ to the .+/.test(l[0]||'')?'The ticket should still read "Admit … to the …".':/Waltzers/.test(l[0])?'It is still a Waltzers ticket. Give ride a new value.':true,
    answer:`name = "Sam"\nride = "Dodgems"\nprint(f"Admit {name} to the {ride}")` },
  { type:'predict', title:'Ticket count',
    learn:`<p>Python works out the right-hand side of <code>=</code> first, then stores the result in the name on the left.</p>`,
    code:`tickets = 5\ntickets = tickets + 3\nprint(tickets)`, options:['5','53','8','tickets + 3'], right:2,
    why:'5 + 3 is 8, and that 8 replaces the old value. A variable only holds the last thing you put in it.' },
  { type:'arrange', title:'Print a ticket',
    learn:`<p><code>input()</code> asks a question, waits, and hands back whatever the person types.</p>`,
    task:`Build a program that asks for a name, then asks for a ride, then prints a ticket such as <code>Zara: Dodgems</code>. One line is a decoy.`,
    lines:['name = input("Name? ")','ride = input("Ride? ")','ticket = f"{name}: {ride}"','print(ticket)'], decoys:['print("ticket")'],
    hints:['You cannot use a variable until a line above has made it.','With speech marks, "ticket" is just a word. Without them, it is your variable.'],
    tests:[{in:['Zara','Dodgems'],want:'Zara: Dodgems'}] },
  { type:'code', title:'Warm welcome',
    learn:`<p>Store each answer in its own variable: <code>pet = input("Pet's name? ")</code></p>`,
    task:`Ask for a name, then ask for a town. If someone types Zara and Leeds, print:<pre>Hello Zara!\nWelcome from Leeds</pre>`,
    start:`name = input("What's your name? ")\n`,
    hints:['Add a second input line and store it in a variable called town.','print(f"Hello {name}!") does the first line. Mind the exclamation mark.'],
    tests:[{in:['Zara','Leeds'],want:'Hello Zara!\nWelcome from Leeds'},{in:['Owen','Cardiff'],want:'Hello Owen!\nWelcome from Cardiff'}],
    answer:`name = input("What's your name? ")\ntown = input("Where are you from? ")\nprint(f"Hello {name}!")\nprint(f"Welcome from {town}")` },
  ]},
{ id:'chippy', name:'The chippy', topic:'Numbers and maths', hue:'#e07a12',
  gist:'Add up orders and share out chips.',
  tasks:[
  { type:'code', title:'Add mushy peas',
    learn:`<p>Numbers go in without speech marks. Python uses <code>+</code> <code>-</code> <code>*</code> <code>/</code> for maths. A number with a decimal point is a <b>float</b>. A whole number is an <b>integer</b>.</p><p><code>:.2f</code> shows two decimal places, which is handy for money.</p>`,
    task:`The customer also wants mushy peas for £1.40. Add them to the order so the total is right.`,
    start:`fish = 6.50\nchips = 3.20\ntotal = fish + chips\nprint(f"Total: £{total:.2f}")`,
    hints:['Make a new variable called peas and give it the value 1.40.','Now add peas on to the end of the total line.'],
    tests:[{want:'Total: £11.10'}], need:[[/1\.40?\b/,'Use the price of the peas, 1.40, somewhere in your program.']],
    answer:`fish = 6.50\nchips = 3.20\npeas = 1.40\ntotal = fish + chips + peas\nprint(f"Total: £{total:.2f}")` },
  { type:'predict', title:'Looks like a number',
    learn:`<p>Check for speech marks. They decide whether something is a number or a string.</p>`,
    code:`cod = "2"\npies = "3"\nprint(cod + pies)`, options:['5','23','2 3','An error'], right:1,
    why:'The speech marks make both of them strings, and + joins strings. Without the marks you would get 5.' },
  { type:'code', title:'The dodgy till',
    learn:`<p><code>input()</code> always gives you a string, even if the person types a number. Wrap it in <code>int()</code> to turn it into an integer.</p>`,
    task:`Pies cost £3 each. Run this and order 4 pies to see what goes wrong. Then fix it so 4 pies cost £12.`,
    start:`pies = input("How many pies? ")\ncost = pies * 3\nprint(f"That's £{cost}")`,
    hints:['"4" * 3 repeats the string, so you get 444.','Change line 1 to pies = int(input("How many pies? ")).'],
    tests:[{in:['4'],want:"That's £12"},{in:['10'],want:"That's £30"}],
    answer:`pies = int(input("How many pies? "))\ncost = pies * 3\nprint(f"That's £{cost}")` },
  { type:'code', title:'Share the chips',
    learn:`<p><code>//</code> divides and throws away the remainder. <code>%</code> gives you only the remainder.</p><p>So <code>7 // 2</code> is <code>3</code> and <code>7 % 2</code> is <code>1</code>.</p>`,
    task:`Ask for the number of chips, then the number of friends. Print how many each friend gets, and how many are left over for the seagull. For 50 chips and 4 friends:<pre>Each: 12\nSeagull: 2</pre>`,
    start:`chips = int(input("How many chips? "))\n`,
    hints:['Ask for friends the same way, with int() round the input().','chips // friends is the share. chips % friends is what the seagull gets.'],
    tests:[{in:['50','4'],want:'Each: 12\nSeagull: 2'},{in:['30','5'],want:'Each: 6\nSeagull: 0'}],
    answer:`chips = int(input("How many chips? "))\nfriends = int(input("How many friends? "))\nprint(f"Each: {chips // friends}")\nprint(f"Seagull: {chips % friends}")` },
  ]},
{ id:'wheel', name:'Big wheel', topic:'Making decisions with if', hue:'#7a3fb0',
  gist:'Choose who gets to ride.',
  tasks:[
  { type:'code', title:'Too short to ride',
    learn:`<p><code>if</code> runs its indented lines only when something is true. <code>else</code> covers every other case.</p><p><code>&gt;=</code> means "greater than or equal to". The colon and the four-space indent both matter.</p>`,
    task:`Change the height so this rider gets turned away. Don't touch the rule on line 2.`,
    start:`height = 135\nif height >= 120:\n    print("Welcome aboard")\nelse:\n    print("Sorry, too short")`,
    hints:['The rule needs 120 or more. Pick something smaller.'],
    need:[[/if\s+height\s*>=\s*120\s*:/,'Put line 2 back to if height >= 120: and only change the height.']],
    tests:[{want:'Sorry, too short'}],
    answer:`height = 110\nif height >= 120:\n    print("Welcome aboard")\nelse:\n    print("Sorry, too short")` },
  { type:'predict', title:'Which queue?',
    learn:`<p><code>elif</code> is short for "else if". Python checks from the top and stops at the first one that is true.</p>`,
    code:`age = 16\nif age > 16:\n    print("Adult")\nelif age >= 13:\n    print("Teen")\nelse:\n    print("Child")`, options:['Adult','Teen','Child','Adult, then Teen'], right:1,
    why:'16 is not greater than 16, so the first test fails. 16 is at least 13, so Python prints Teen and skips the rest.' },
  { type:'code', title:'Gold wristband',
    learn:`<p>One <code>=</code> stores a value. Two, <code>==</code>, asks "are these the same?"</p>`,
    task:`Line 2 has two mistakes. Fix it so gold wristbands skip the queue and every other colour joins it.`,
    start:`colour = input("Wristband colour? ")\nif colour = "gold"\n    print("Skip the queue")\nelse:\n    print("Join the queue")`,
    hints:['Are you storing a value or comparing two?','What goes at the end of every if line?'],
    tests:[{in:['gold'],want:'Skip the queue'},{in:['blue'],want:'Join the queue'}],
    answer:`colour = input("Wristband colour? ")\nif colour == "gold":\n    print("Skip the queue")\nelse:\n    print("Join the queue")` },
  { type:'code', title:'Ticket prices',
    learn:`<p>Think about the edges. Bugs love the exact age where one price changes to the next.</p>`,
    task:`Ask for an age and print the price:<ul><li>under 5: <code>Free</code></li><li>5 to 15: <code>£3</code></li><li>16 and over: <code>£5</code></li></ul>`,
    start:`age = int(input("How old are you? "))\n`,
    hints:['Start with if age < 5: and print Free, indented by four spaces.','Next is elif age < 16: for £3. Then else: for £5.'],
    tests:[{in:['4'],want:'Free'},{in:['5'],want:'£3'},{in:['15'],want:'£3'},{in:['16'],want:'£5'},{in:['40'],want:'£5'}],
    answer:`age = int(input("How old are you? "))\nif age < 5:\n    print("Free")\nelif age < 16:\n    print("£3")\nelse:\n    print("£5")` },
  ]},
{ id:'pennies', name:'Penny falls', topic:'Repeating with for', hue:'#b8860b',
  gist:'Drop coins without copying lines.',
  tasks:[
  { type:'code', title:'Drop more coins',
    learn:`<p>A <code>for</code> loop repeats its indented lines. <code>range(5)</code> counts 0, 1, 2, 3, 4. That is five numbers, starting at zero.</p>`,
    task:`Change the loop so it drops 8 coins.`,
    start:`for coin in range(5):\n    print("Clink", coin)`,
    hints:['The number in the brackets is how many times the loop runs.'],
    tests:[{want:[0,1,2,3,4,5,6,7].map(n=>'Clink '+n).join('\n')}], need:[[/\bfor\b/,'Keep the for loop. It saves you writing eight print lines.']],
    answer:`for coin in range(8):\n    print("Clink", coin)` },
  { type:'predict', title:'Where does it stop?',
    learn:`<p>Give <code>range()</code> two numbers and it starts at the first.</p>`,
    code:`for n in range(1, 4):\n    print(n)`, options:['1 2 3 4','0 1 2 3','1 2 3','1 4'], right:2, note:'Each number is on its own line. We have squashed them on to one line here.',
    why:'range stops before the second number. To include 4 you would need range(1, 5).' },
  { type:'arrange', title:'Count the winnings',
    learn:`<p>To add things up, start a total at zero <em>before</em> the loop and add to it <em>inside</em> the loop.</p>`,
    task:`Build a program that adds 1 + 2 + 3 + 4 and prints <code>10</code>, once. One line is a decoy, so look closely at the indents.`,
    lines:['total = 0','for coin in range(1, 5):','    total = total + coin','print(total)'], decoys:['    print(total)'],
    hints:['Indented lines belong to the loop, so they run every time round.','The answer should only be printed after the loop has finished.'],
    tests:[{want:'10'}] },
  { type:'code', title:'Coin table',
    learn:`<p>The loop variable changes each time round, so you can use it in your sums.</p>`,
    task:`Ask what a coin is worth in pence. Print the value of 1 to 10 of them. If someone types 2, the output starts:<pre>1 x 2p = 2p\n2 x 2p = 4p\n3 x 2p = 6p</pre>and ends with <code>10 x 2p = 20p</code>.`,
    start:`value = int(input("Coin value in pence? "))\n`,
    hints:['range(1, 11) counts from 1 to 10.','Inside the loop: print(f"{n} x {value}p = {n * value}p")'],
    need:[[/\bfor\b/,'Use a for loop, so you only write the print line once.']],
    tests:[2,5].map(v=>({in:[''+v],want:Array.from({length:10},(_,i)=>`${i+1} x ${v}p = ${(i+1)*v}p`).join('\n')})),
    answer:`value = int(input("Coin value in pence? "))\nfor n in range(1, 11):\n    print(f"{n} x {value}p = {n * value}p")` },
  ]},
{ id:'ghost', name:'Ghost train', topic:'Repeating with while', hue:'#5d5478',
  gist:'Keep going until something changes.',
  tasks:[
  { type:'code', title:'A longer tunnel',
    learn:`<p>A <code>while</code> loop keeps going for as long as its test is true. Use it when you don't know in advance how many goes you need.</p>`,
    task:`Make the ride start 10 tunnels away from the exit.`,
    start:`distance = 5\nwhile distance > 0:\n    print("Tunnel", distance)\n    distance = distance - 1\nprint("Boo!")`,
    hints:['The loop counts down from wherever distance starts.'],
    need:[[/\bwhile\b/,'Keep the while loop.']],
    tests:[{want:[10,9,8,7,6,5,4,3,2,1].map(n=>'Tunnel '+n).join('\n')+'\nBoo!'}],
    answer:`distance = 10\nwhile distance > 0:\n    print("Tunnel", distance)\n    distance = distance - 1\nprint("Boo!")` },
  { type:'predict', title:'Speeding up',
    learn:`<p>The test is checked before each trip round the loop, not halfway through.</p>`,
    code:`speed = 1\nwhile speed < 20:\n    speed = speed * 2\nprint(speed)`, options:['16','20','32','It never stops'], right:2,
    why:'It goes 1, 2, 4, 8, 16. 16 is still under 20, so it doubles once more to 32, and then the test fails.' },
  { type:'code', title:'Stuck in the tunnel',
    learn:`<p>If the test never becomes false you get an <b>infinite loop</b>. It happens to everyone. Press <b>Stop</b> to get out.</p>`,
    task:`Run this and it flickers forever. Fix it so it prints Flicker 3, Flicker 2, Flicker 1, then Dark.`,
    start:`lights = 3\nwhile lights > 0:\n    print("Flicker", lights)\nprint("Dark")`,
    hints:['lights never changes, so lights > 0 is always true.','Add an indented line at the end of the loop: lights = lights - 1'],
    need:[[/\bwhile\b/,'Keep the while loop and fix it from the inside.']],
    tests:[{want:'Flicker 3\nFlicker 2\nFlicker 1\nDark'}],
    answer:`lights = 3\nwhile lights > 0:\n    print("Flicker", lights)\n    lights = lights - 1\nprint("Dark")` },
  { type:'code', title:'Secret password',
    learn:`<p><code>!=</code> means "is not equal to". It is perfect for asking again until the answer is right.</p>`,
    task:`The password is <code>boo</code>. Keep asking until someone gets it. Print <code>Wrong</code> after each bad guess, and <code>Doors open</code> once they are in.`,
    start:`guess = input("Password? ")\n`,
    hints:['Start the loop with while guess != "boo":','Inside the loop, print Wrong and then ask again with guess = input("Password? ").'],
    need:[[/\bwhile\b/,'Use a while loop, because you do not know how many guesses it will take.']],
    tests:[{in:['hi','ghost','boo'],want:'Wrong\nWrong\nDoors open'},{in:['boo'],want:'Doors open'}],
    answer:`guess = input("Password? ")\nwhile guess != "boo":\n    print("Wrong")\n    guess = input("Password? ")\nprint("Doors open")` },
  ]},
{ id:'claw', name:'Claw machine', topic:'Lists', hue:'#d6336c',
  gist:'Keep lots of things in one variable.',
  tasks:[
  { type:'code', title:'Fill the machine',
    learn:`<p>A <b>list</b> holds many values in order, inside square brackets. <code>.append()</code> adds one to the end. A <code>for</code> loop can visit each item in turn.</p>`,
    task:`Add one more prize of your own, using <code>append</code>.`,
    start:`prizes = ["teddy", "keyring", "alien"]\nprizes.append("penguin")\nfor prize in prizes:\n    print(prize)`,
    hints:['Copy line 2 on to a new line below it, then change the prize.'],
    need:[[/append[\s\S]*append/,'Use append a second time to add your prize.']],
    check:l=>l.length===5&&l.slice(0,4).join()==='teddy,keyring,alien,penguin'?true:'The machine should hold the first four prizes, then yours. That makes five.',
    answer:`prizes = ["teddy", "keyring", "alien"]\nprizes.append("penguin")\nprizes.append("robot")\nfor prize in prizes:\n    print(prize)` },
  { type:'predict', title:'Grab number 1',
    learn:`<p>Each item has a position number, called its <b>index</b>. Use square brackets to pick one out.</p>`,
    code:`prizes = ["teddy", "keyring", "alien"]\nprint(prizes[1])`, options:['teddy','keyring','alien','1'], right:1,
    why:'Python counts from 0. So prizes[0] is teddy and prizes[1] is keyring.' },
  { type:'code', title:'The claw misses',
    learn:`<p><code>len()</code> tells you how many items are in a list. Ask for an index that does not exist and you get an <b>IndexError</b>.</p>`,
    task:`Fix this so it prints:<pre>There are 3 prizes\nThe last one is penguin</pre>`,
    start:`prizes = ["teddy", "alien", "penguin"]\nprint(f"There are {len(prizes)} prizes")\nprint(f"The last one is {prizes[3]}")`,
    hints:['Three items, counting from 0. What is the last index?','prizes[2] works. So does prizes[-1], which always means the last item.'],
    need:[[/prizes\s*\[/,'Get the last prize out of the list with prizes[ ].']],
    tests:[{want:'There are 3 prizes\nThe last one is penguin'}],
    answer:`prizes = ["teddy", "alien", "penguin"]\nprint(f"There are {len(prizes)} prizes")\nprint(f"The last one is {prizes[-1]}")` },
  { type:'code', title:'Too heavy to lift',
    learn:`<p>Put an <code>if</code> inside a <code>for</code> and you can pick through a list. Lines inside the <code>if</code> are indented twice.</p>`,
    task:`The claw can lift up to 250 grams, including exactly 250. Print each weight it can lift, then how many there were:<pre>120\n90\n250\nCan lift: 3</pre>`,
    start:`weights = [120, 340, 90, 410, 250]\ncount = 0\n`,
    hints:['Loop with for weight in weights: then test if weight <= 250:','Inside the if, print the weight and do count = count + 1. Print the count after the loop, with no indent.'],
    need:[[/\bfor\b/,'Use a for loop to visit each weight.'],[/\bif\b/,'Use an if to test each weight.']],
    tests:[{want:'120\n90\n250\nCan lift: 3'}],
    answer:`weights = [120, 340, 90, 410, 250]\ncount = 0\nfor weight in weights:\n    if weight <= 250:\n        print(weight)\n        count = count + 1\nprint(f"Can lift: {count}")` },
  ]},
{ id:'ices', name:'Ice creams', topic:'Functions', hue:'#0f8f95',
  gist:'Teach Python a new trick.',
  tasks:[
  { type:'code', title:'One more scoop',
    learn:`<p>A <b>function</b> is a named set of instructions. <code>def</code> creates it. Nothing happens until you <b>call</b> it by name.</p><p>The value in the brackets, here <code>flavour</code>, can be different every time.</p>`,
    task:`Call the function again to add a third scoop, in any flavour you like.`,
    start:`def scoop(flavour):\n    print(f"One scoop of {flavour}")\n\nscoop("vanilla")\nscoop("mint")`,
    hints:['Add one more line at the bottom that looks like the last one.'],
    need:[[/(^\s*scoop\s*\([\s\S]*){3}/m,'Call scoop( ) a third time, instead of adding another print.']],
    check:l=>l.length>=3&&l.every(x=>/^One scoop of ./.test(x))?true:'There should be at least three scoops, each made by calling scoop( ).',
    answer:`def scoop(flavour):\n    print(f"One scoop of {flavour}")\n\nscoop("vanilla")\nscoop("mint")\nscoop("salted caramel")` },
  { type:'predict', title:'What comes back?',
    learn:`<p><code>return</code> hands a value back to the place that called the function.</p>`,
    code:`def double(n):\n    return n * 2\n\nprint(double(3) + 1)`, options:['7','8','6','double(3) + 1'], right:0,
    why:'double(3) hands back 6, so the last line becomes print(6 + 1).' },
  { type:'arrange', title:'Price machine',
    learn:`<p>A function that uses <code>return</code> lets the rest of your program use the answer.</p>`,
    task:`Build a function where a cone costs £2, plus £1 for each scoop. Then use it to print the price of 3 scoops, which is <code>5</code>. One line is a decoy.`,
    lines:['def price(scoops):','    cost = 2 + scoops','    return cost','print(price(3))'], decoys:['    print(cost)'],
    hints:['def comes first, and its indented lines go underneath.','The last line prints whatever the function hands back, so it needs a return.'],
    tests:[{want:'5'}] },
  { type:'code', title:'Fancy a flake?',
    learn:`<p>Functions can take more than one value, separated by commas. <code>True</code> and <code>False</code> are <b>Booleans</b>, and an <code>if</code> can test one directly: <code>if flake:</code></p>`,
    task:`Write a function called <code>order_total</code> that takes <code>scoops</code> and <code>flake</code>. Each scoop is £2. A flake adds £1. <b>Return</b> the total. We'll test it with our own orders.`,
    start:`def order_total(scoops, flake):\n    # your code here\n    return 0\n\nprint(order_total(2, True))`,
    hints:['Start with total = scoops * 2 inside the function.','Then if flake: add 1 to total. Finish with return total.'],
    tests:[{after:'print(order_total(2, True))',want:'5'},{after:'print(order_total(3, False))',want:'6'},{after:'print(order_total(1, True))',want:'3'}],
    answer:`def order_total(scoops, flake):\n    total = scoops * 2\n    if flake:\n        total = total + 1\n    return total\n\nprint(order_total(2, True))` },
  ]},
];

/* Free-play programs for the beach. */
const SKETCHES = [
{ name:'Spirograph', code:`import turtle

pen = turtle.Turtle()
pen.speed(0)
pen.pensize(2)
colours = ["crimson", "orange", "gold", "teal", "royalblue", "purple"]

# Try changing 59 to 89, 91 or 121
for i in range(90):
    pen.color(colours[i % 6])
    pen.forward(i * 2)
    pen.left(59)
` },
{ name:'Beach hut', code:`import turtle

pen = turtle.Turtle()
pen.speed(6)
pen.pensize(3)

def block(colour, width, height):
    pen.fillcolor(colour)
    pen.begin_fill()
    for side in range(2):
        pen.forward(width)
        pen.left(90)
        pen.forward(height)
        pen.left(90)
    pen.end_fill()

def move(x, y):
    pen.penup()
    pen.goto(x, y)
    pen.pendown()

# Walls, one stripe at a time
for stripe in range(6):
    move(-90 + stripe * 30, -120)
    if stripe % 2 == 0:
        block("hotpink", 30, 140)
    else:
        block("white", 30, 140)

# Roof
move(-110, 20)
pen.fillcolor("teal")
pen.begin_fill()
pen.goto(0, 110)
pen.goto(110, 20)
pen.goto(-110, 20)
pen.end_fill()

# Door
move(-25, -120)
block("gold", 50, 90)
pen.hideturtle()
` },
{ name:'Firework', code:`import turtle
import random

pen = turtle.Turtle()
pen.speed(0)
pen.hideturtle()
colours = ["crimson", "orange", "gold", "hotpink", "teal"]

def firework(x, y, size):
    pen.color(random.choice(colours))
    for spark in range(18):
        pen.penup()
        pen.goto(x, y)
        pen.setheading(spark * 20)
        pen.forward(size / 4)
        pen.pendown()
        pen.forward(size)
        pen.dot(6)

for i in range(5):
    x = random.randint(-120, 120)
    y = random.randint(-90, 110)
    firework(x, y, random.randint(20, 50))
` },
{ name:'Guess the number', code:`import random

secret = random.randint(1, 50)
guess = 0
goes = 0

while guess != secret:
    guess = int(input("Guess 1 to 50: "))
    goes = goes + 1
    if guess < secret:
        print("Higher!")
    elif guess > secret:
        print("Lower!")

print(f"Got it in {goes} goes")
` },
{ name:'Rock, paper, scissors', code:`import random

choices = ["rock", "paper", "scissors"]
beats = {"rock": "scissors", "paper": "rock", "scissors": "paper"}
score = 0

for game in range(3):
    you = input("rock, paper or scissors? ").lower()
    computer = random.choice(choices)
    print(f"Computer picks {computer}")
    if you not in choices:
        print("That's not one of the choices!")
    elif you == computer:
        print("Draw")
    elif beats[you] == computer:
        print("You win")
        score = score + 1
    else:
        print("Computer wins")

print(f"You won {score} out of 3")
` },
{ name:'Blank page', code:`` },
];

/* Things to spend tickets on. */
const PRIZES = [
{ id:'shades', name:'Sunglasses', cost:20, slot:'eyes' },
{ id:'scarf', name:'Striped scarf', cost:30, slot:'neck' },
{ id:'bucket', name:'Bucket hat', cost:40, slot:'head' },
{ id:'medal', name:'Gold medal', cost:50, slot:'neck' },
{ id:'party', name:'Party hat', cost:50, slot:'head' },
{ id:'stars', name:'Star glasses', cost:50, slot:'eyes' },
{ id:'crown', name:'Crown', cost:80, slot:'head' },
];
