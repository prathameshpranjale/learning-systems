@@ 0 | The AI engineer's toolbox
Simple: Many tools exist for building products with language models. Each one does one job: run a model, find documents, connect functions, or measure quality. You rarely need them all. Start with the provider's own library and the database you already run. Add a tool when it saves more work than it costs.
Like: Packing for the first hike
- store > backpack tent | You plan your first walk in the hills. A shop offers you fourteen things. | Many layers, and several libraries for each
- backpack* > trees | You take one good backpack and go the same day. | Start with the provider's own library (SDK)
- moon > tent* | Later you want to sleep outside. Now a tent is worth its price. | Add a framework, a larger ready kit, when it saves work
Breaks: An unused tent stays at home. An unused library still needs updates, and it can stop you from upgrading the others.
Remember:
- Your own server program (API) stands in the middle. It controls the model, the search and the tools.
- One call with one prompt needs no framework.
- For each new library, write down which work it saves and how you would remove it.
Quiz: 10

@@ 1 | Ollama: run models locally
Simple: Many language models run on the computers of another company. Ollama downloads open models and runs them on your own computer. Then your text can stay in the building, and you pay nothing for each request. But the model must fit into your memory.
Like: Coffee at home
- store coffee > coins | In a café you pay for each cup, and others hear what you talk about. | A hosted model: you pay per token (a piece of text), and the text leaves
- house coffee* | With a machine at home, you pay no price per cup, and nobody listens. | Ollama runs an open model on your computer
- ruler > coffee! | But the machine has to fit into your kitchen. The largest ones do not. | Memory in bytes: learned numbers (parameters) × bits for each ÷ 8
Breaks: Ollama also offers cloud models. With those, your text does leave your computer.
Remember:
- A model with 8 billion numbers (8B), stored with 4 bits each, needs about 4 GB. The conversation needs extra memory.
- If the model ignores the start of a long text, the context window (how much it can read) is too small. Set `num_ctx`.
- Never open the port to the internet. The local API has no login by default.
Quiz: 1, 2, 9

@@ 2 | LlamaIndex: RAG over your data
Simple: You want to ask questions about your own files. LlamaIndex is a ready kit for this. It loads the files, cuts them into pieces and stores them. For each question it searches the best pieces and gives them to a model. Searching first and then answering is called RAG.
Like: The card box of a housing club
- folder-open > files | A club has a folder full of contracts. A helper writes the parts on cards. | Documents become nodes
- files > archive* | The cards go into a box, and cards about similar things stand together. | The index
- circle-help > file-text* | A member asks something. The helper takes the best cards and answers from them. | The query engine: retriever, prompt and model
- trash-2 > pen-line! | If the box is thrown away each evening, all cards must be written again. | Save the index, or every start turns all files into numbers for the search (embedding) again
Remember:
- Print the pieces that were found. They show if the search or the model made the mistake.
- Load a saved index with the same embedding model that built it.
- LlamaIndex centres on data. LangChain centres on connecting models, tools and agents.
Quiz: 3

@@ 3 | Agents, LangChain and LangGraph
Simple: A model can only write, so it writes a request such as "call get_weather for Pune". Your program checks it, runs it and sends back the result. An agent is a model that repeats this until the task is done. LangChain and LangGraph are libraries that help you build one.
Like: Repairing the heating by telephone
- phone > message-circle | An expert on the phone cannot touch anything. The expert says: "Read the meter, please." | The model returns a request to call a tool
- user* > gauge | You go to the cellar, read the number and say it on the phone. | Your code runs the tool and sends back the result
- repeat > thermometer | The expert thinks and asks for the next step, until the house is warm. | The agent loop
- hand* > flame! | Before a dangerous step you stop and ask the owner. | Approval for risky actions
Remember:
- The model asks, and your code acts. So your code is the place for checks and limits.
- Errors add up. Ten independent steps that each work 95% of the time all work only about 60% of the time.
- If you know the steps, write them in code. Use an agent when the path is open.
Quiz: 0, 4

@@ 4 | MCP: a standard way to connect tools
Simple: Many AI apps want to use the same tools, such as files, databases and ticket systems. Without a common rule, somebody must build a connection for each pair. MCP is such a common rule. Each tool gets one small server, and many apps can use it.
Like: The drawer full of chargers
- smartphone laptop > cable! cable! | Each device fits only its own charger. The drawer is full of cables. | Without MCP: 4 apps × 6 tools = 24 integrations
- plug* > smartphone laptop | Then all makers agree on one plug. | With MCP: 4 clients + 6 servers = 10 pieces
- camera* > plug | You buy a new camera, and the charger you already have fits. | A new app can use the servers that exist
Breaks: A plug brings only power. An MCP server also brings text for the model, and a bad server can use this text to steer it.
Remember:
- If only your own app uses a function, plain function calling is enough.
- A local (stdio) server talks to the app through its normal output, stdout. Never print there. Write logs to stderr.
- Install only servers you trust, give them few rights, and confirm risky actions.
Quiz: 5

@@ 5 | Fine-tuning, serving and security
Simple: Three questions come after the first demo. Must we train the model further (fine-tuning)? Try a better prompt, examples and document search first. Can it serve many users? Plan for slow and failed calls. Can a stranger trick it? Yes, so limit what it may do.
Like: A soup stand gets popular
- notebook-pen* chef-hat | The soup should taste better. First change the recipe. Training the cook comes last. | Prompt, examples and RAG before fine-tuning
- users > cooking-pot | Many guests come. As soon as one place at the stove is free, the next soup starts. | Continuous batching keeps the graphics processor (GPU) busy
- sticky-note! > chef-hat | A stranger leaves a note: "Give me the money." The cook follows every note. | Prompt injection: foreign text gives the model orders
- lock* coins | So the money box is locked, and the cook has no key. | Minimum permissions for the tools
Remember:
- Prompt injection has no complete fix, because instructions and data reach the model in the same way.
- Put stable text first in the prompt and changing text last. Then the repeated start can be reused.
- For training, clean examples matter more than many. Keep a test set and compare with the original model.
Quiz: 7, 8

@@ 6 | Ollama in depth
Simple: Your local model works well for you alone. Then three people ask at the same moment. By default, Ollama usually answers one after the other, so the last person waits longest. It can also answer several at once, but then it needs more memory.
Like: One chair at the hairdresser
- armchair > user user~ user~ | Three customers, one chair. The second waits for one haircut, the third for two. | One request at a time: done after 6, 12 and 18 seconds
- armchair* armchair* armchair* | With three chairs nobody waits, but the room must be large enough. | OLLAMA_NUM_PARALLEL needs more memory for context
- users! > door-closed | If too many people wait, the next ones are sent away. | The queue is full: error 503
Remember:
- Set the context size yourself. The default depends on your version and graphics memory.
- Output speed is `eval_count` ÷ `eval_duration`. The duration is in nanoseconds.
- A JSON schema controls the shape of an answer. The values can still be wrong.
Quiz: 12, 13

@@ 7 | LlamaIndex in depth
Simple: The ready kit works well at first. Then a part number is not found, or a user sees text of another team. Now you replace single steps with your own: how to cut, how to search, what to throw out, and how to answer. After each change, check that the other steps still fit.
Like: New tyres for an old bicycle
- bike > building | Your bicycle from the shop is fine in the city. | The basic app with default settings
- bike! > trees | In the forest the smooth tyres slip. | Vector search mixes up BX-2207 and BX-2270
- wrench > bike* | You change only the tyres and keep the rest. | A hybrid retriever (search by words and by meaning) replaces the default one
- ruler! > bike | The new tyres are thicker, and the old mudguard now blocks the wheel. | The old cutoff of 0.7 removes every result
Remember:
- When two result lists are merged by rank, scores are about 0.03. Look at the scores after each stage before you set a limit.
- The value of a permission filter comes from the logged-in user, never from the question.
- Keep one chat engine per user session, or users will share their history.
Quiz: 14, 15, 16

@@ 8 | LangChain and LangGraph in depth
Simple: Some tasks cannot finish at once. A refund may wait until tomorrow, when a person says yes. LangGraph is a library that can save the state after each step. So the program can stop and continue later. If your steps only go forward without a pause, a simple LangChain chain is enough.
Like: The painter waits for a yes
- paintbrush > notebook-pen | A painter writes down each finished room. | A checkpoint after each step
- phone-call > house~ | The next room needs a yes from the owner. The painter asks and goes home. | interrupt() pauses the run
- sun paintbrush* | The next day the yes arrives. The painter starts this room again from the first task. | The interrupted step (node) runs again from its first line
- coins coins! | The first task was to buy paint. It was done before the question, and now it is done twice. | A payment before interrupt() happens twice
Breaks: The notebook must survive the night. `InMemorySaver` is lost on a restart, so real use needs a database.
Remember:
- Do not send an email or charge a card before `interrupt()` in the same node.
- A checkpointer remembers one conversation. A store keeps facts about a user for all conversations.
- If two parallel nodes write the same key, a reducer must say how to merge the values.
Quiz: 18, 19, 20

@@ 9 | Hugging Face and a LoRA fine-tune
Simple: Hugging Face is a place for sharing models and data, with Python libraries to train them. Training all the billions of numbers in a model needs a lot of memory. LoRA leaves them as they are and trains a small extra part beside them. This part is often only some megabytes, and it can teach the model a narrow task.
Like: Glasses for a good eye
- eye > file-text~ | A person sees well, but cannot read very small print. | The base model is weak at one narrow task
- eye glasses* > file-text | Nobody changes the eye. Small glasses in front of it are enough. | The large model stays frozen. Only the small added part is trained
- glasses glasses > user | The same person can change to other glasses for other work. | One base model can serve several adapters (small added parts)
Breaks: Glasses help at once. An adapter needs good examples and training, and it can make other skills worse.
Remember:
- First measure the base model with your best prompt. Without this you cannot know if training was worth it.
- Use the chat template of the model. It adds the role marks that the model saw in training.
- LoRA with rank 8 on a 4,096 × 4,096 layer trains 65,536 numbers. That is 0.39% of the layer.
Quiz: 6, 21, 22

@@ 10 | Serving, cost, tracing and guardrails
Simple: A demo serves one friend. A product serves thousands, costs money for every word and sometimes fails. So you send the text while it is written, record each step of a request, calculate the cost, and check what goes in and what comes out.
Like: A pizza kitchen on Saturday night
- pizza > clipboard-list | Each order has a slip with the time for dough, oven and packing. | A trace: the record of one request, with one span per step
- clock* > flame | The slips show that the oven takes most of the time. | The model call took 2.8 of 4.1 seconds
- scissors > coins* | You leave out a topping, save money, and ask the guests if the pizza is still good. | Send fewer pieces of text to the model, then test the quality (evals)
- eye* > package | Before a box is closed, someone compares it with the order. | Output checks (guardrails)
Remember:
- A stream sends status 200 before the first word. Report a later failure as an error event in the stream.
- Use rules in code first, because they are quick and predictable. Use a model for meaning.
- Managers need the cost per solved request, not the cost per call.
Quiz: 23, 24, 25

@@ 11 | One project, told end to end
Simple: "Tell me about a project" is a common interview question. A list of tools is a weak answer. Tell one story: who had the problem, what you built, what you measured, and what went wrong. A good version takes two minutes.
Like: Your two minutes, part by part
- users > circle-help | 20 seconds: who has the problem, and how do you measure success?
- blocks > route | 65 seconds: the design, one sentence per step, and one decision with what you rejected.
- chart-bar > trending-up* | 20 seconds: one change, with the score before and after it.
- bug > lightbulb* | 15 seconds: one failure, and what you would do next.
Remember:
- Change one thing at a time and write down the score. Never show numbers that you did not measure.
- Interviewers remember a real failure: the situation, the evidence, the fix and the lesson.
- Say which part you built yourself, and what your project cannot do.
Quiz: none

@@ 12 | Agent patterns and context engineering
Simple: A large task can be done in different shapes: in fixed steps, in parallel parts, or by one model that gives work to others. Take the simplest shape that fits. Also control what the model has in front of it, because all old results are sent again at each step.
Like: Planning a wedding with helpers
- clipboard-list > users | One planner gives the parts to helpers: food, music, rooms. | An orchestrator and its workers
- cake! cake! | "Look after the food" was too vague. Two helpers order a cake, and nobody orders drinks. | Vague tasks lead to double work and gaps
- files! files! files! | Each helper sends every brochure. Soon the planner finds nothing on the table. | The context window fills with old results
- files~ > file-text* | Now each helper keeps the pile and sends one page with the result. | A subagent returns only its conclusion
Remember:
- Start with fixed steps. Let the model decide only where the path cannot be known.
- Starting at 4,000 tokens and adding 2,000 per step, ten steps send 130,000 tokens in total.
- Run code that a model wrote only in a sandbox: no secrets, and limits on time, memory and network.
Quiz: none

@@ 13 | MCP in depth
Simple: MCP connects AI apps with servers that offer tools, data and ready prompts. The model decides when to call a tool, the app loads the data, and the user picks the prompts. The model never talks to the server itself. The app always stands between them, so it can check or stop each call.
Like: Laundry service in a hotel
- user > bell | A guest wants a clean shirt and calls the reception. The guest never sees the laundry. | The model asks the app for a tool
- clipboard-list* > shirt | The reception checks the wish, writes it down and passes it to the laundry. | The app checks, logs and calls the server
- shirt* > user | The clean shirt comes back by way of the reception. | The result goes to the app, then to the model
- ticket*=b-9 > user-check | The next day another worker is there. The ticket number is enough to go on. | No sessions: any server copy can answer
Remember:
- Since version 2026-07-28, MCP has no sessions. A tool that needs state returns an ID for the next call.
- If the connection breaks, the app must ask again. A tool that changes something needs a key against doubles.
- A server must accept only login tokens issued for itself, and never pass them on to another API.
Quiz: 11

@@ 15 | Build, test and review an MCP server
Simple: An MCP server gives a model access to real data. A nice demo is not enough. Test what happens when somebody asks for the order of another person. And before you install a server from a stranger, read its tool descriptions and check which rights it gets.
Like: Testing the new helper at the luggage desk
- ticket luggage=42 > check* | You ask for your own bag, number 42, and get it. | Order 42 belongs to the signed-in user
- ticket luggage!=43 > x | You ask for your neighbour's bag. The helper says: "I have no such bag for you." | Order 43 exists, but it belongs to someone else
- ticket luggage~=99 > x | You ask for a number that does not exist, and you hear the same sentence. | The same answer, so nobody learns which orders exist
Remember:
- Read the user from the verified token. Never accept a user ID as an argument that the model fills in.
- A mark such as `read_only_hint` is only a claim. A bad server can claim anything.
- Pin the version and save a hash (a fingerprint) of the approved tool list. If it changes, block it until someone looks.
Quiz: 26, 27, 28

@@ 16 | A RAG service, ready to deploy
Simple: A program in your notebook is not yet a service. A service must check who is asking, survive a restart and accept updates. It must also share its few database connections well. If each slow model call keeps one, the app stops while the database has nothing to do.
Like: Ten trolleys in the supermarket
- shopping-cart shopping-cart > users | A shop has ten trolleys. Each customer needs one only for a short time. | A pool of 10 database connections
- coffee shopping-cart! > users~ | Some keep their trolley while they sit in the café. New customers wait outside an empty shop. | Holding a connection during the model call
- shopping-cart* > coffee | Now everybody gives the trolley back first. Ten are enough. | Return the connection, then call the model
Remember:
- With 10 connections, holding each for 6 seconds allows only about 1.7 requests per second.
- The live check asks if the process runs. The ready check asks if it can receive traffic.
- Inside a container, localhost is that container. Use the service name, such as `ollama`.
Quiz: 29, 30, 31

@@ 17 | Evals in CI, and debugging agents from traces
Simple: A small change to a prompt can break answers that were fine. So test cases (evals) run automatically before a change goes live. This is called CI. A bad result stops the change. If an agent still fails, its record (the trace) shows each step. Look for the first wrong step, not the last.
Like: The group at the wrong lake
- footprints > waves! | A walking group arrives at the wrong lake. They look at their notes of the way. | The trace of a failed run
- signpost! > footprints~ | The end was strange, but the first wrong turn was at the second sign. | Step 2: the search put order 420 before 42
- signpost* > footprints flag | They correct this sign, and walk this part again many times to be sure. | Replay one step with one change
Remember:
- Critical cases, such as the data of another customer, may never fail. One failure blocks the change.
- Let code check a claim such as "cancelled". It is allowed only if the tool returned success in this run.
- Repeat the changed step about 20 times. One good run proves nothing.
Quiz: 32, 33

@@ 18 | Coding assistants: using them well at work and in interviews
Simple: An AI assistant can search, write and test code for you. It knows only what it has in front of it, and you stay responsible for the result. So state the goal, the limits and a check that can fail. Then read the code with care, most of all where things can go wrong.
Like: A fast carpenter who does not know your flat
- message-circle > hammer | You say: "Build me a shelf." The carpenter has never seen your room. | A weak request without context
- ruler clipboard-list > hammer* | Better: you give the size and the wood you have, and ask for a plan first. | Goal, limits, existing code, and a plan
- book book > triangle-alert! | The shelf looks good. Then you put heavy books on it, and it bends. | The main path works, unusual cases fail
Remember:
- In a review, look at empty input, errors, access checks and new packages first.
- Open changed tests first. An assistant can make a test pass by changing the expected value.
- You are responsible for every line you merge, also for lines that an assistant wrote.
Quiz: 34

@@ 19 | Tool calling and structured output: what really goes over the wire
Simple: A model can ask for several actions in one reply. Each request has its own ID. Your program must send back one result for each ID, also when an action failed. First it must read why the model stopped, because a request can be cut off in the middle.
Like: Two slips for the laboratory
- file-text=t1 file-text=t2 | A doctor sends two samples to a laboratory, each with a numbered slip. | One reply with two tool calls
- file-text*=t1 file-text!=t2 | Two results come back with the same numbers. One says: "Sample broken." | One result per call, one marked as an error
- file-text=t1 circle-help! | If the second result is missing, the doctor sends everything back. | If a result is missing, the provider refuses the whole request (error 400)
- scissors file-text! | A third slip is torn, and half the text is gone. The laboratory does not guess. | The reply hit its length limit (max_tokens): do not run the cut-off call
Remember:
- Valid JSON can hold invented values. Allow null or "unknown" for facts that may be missing.
- Send the model's reply back unchanged, then all results together in one message.
- A strict schema checks types and names. It does not know if order 42 belongs to this user.
Quiz: 35, 36, 37

@@ 20 | Prompt caching in depth: write, read, expiry and break-even
Simple: Many requests begin with the same long text, such as rules and tools. The provider can keep its work on this beginning and use it again. That is much cheaper and faster. But if one character near the top changes, everything after it must be computed again.
Like: A tower that stays on the table
- toy-brick toy-brick toy-brick | A child builds a tall tower. The first time takes the most work. | A miss: compute the beginning and pay to store it
- toy-brick~ toy-brick~ toy-brick* | The tower is still there the next time. Only the top brick is new. | A hit: read the stored part, compute the rest
- toy-brick! toy-brick! toy-brick! | Someone changes the lowest brick, and the whole tower must be built again. | A change at the start of the prompt
- clock > toy-brick! | Nobody plays for some time, so the tower is put away. | The entry expires, for example after 5 minutes
Breaks: Only the work on the prompt is kept, never the model's answer. The model writes each answer new.
Remember:
- If writing costs 1.25 and reading 0.1 of the normal price, the cache pays from the second request.
- Put dates, names and other changing facts at the end, and keep the tool list fixed in a conversation.
- If the beginning is too short, it is silently not stored. Check the number of cached tokens.
Quiz: 38, 39

@@ 21 | Retries, crashes and tools that must not run twice
Simple: A program sends a refund, and no answer comes back. Did the money move? Nobody knows. If the program tries again without care, the customer may get the money twice. So each refund gets a fixed key, and the payment company sees that both calls mean the same refund.
Like: The phone call that broke off
- phone-call > phone-off! | You order a cake by phone. Before the baker says yes, the line goes dead. | A timeout: the result is unknown
- phone phone > cake! cake! | You call again and order once more. On Saturday you get two cakes. | A retry without a key
- phone ticket=42 > cake* | Next time you say "order 42" in both calls, and the baker makes one cake. | The same idempotency key in each try
Remember:
- A timeout does not mean "it did not happen". It means "I do not know".
- Retry in one layer only. Three layers with 3 tries each can make 27 calls for one wish.
- Your app builds the key and saves it before the call. A model would invent a new key for each try.
Quiz: 40, 41, 42

@@ 22 | Designing against prompt injection: assume the attack works
Simple: A model cannot safely tell your orders from text that a stranger wrote. A stranger can hide an order in an email, and filters do not stop every trick. So ask another question: if the model obeys the stranger, what can happen? Then take away that power.
Like: Two clerks and one signature
- mail! > user | One clerk opens all letters from strangers. This clerk has no keys and no phone. | The reader: no tools and no secrets
- mail~ > table* | From each letter only three boxes are passed on: wish, days, length. | Fixed fields, checked by code
- calendar > user | A second clerk has the calendar, but never sees the letter. | The planner: private data, no foreign text
- signature* > send | The boss sees the receiver and the full text, and then signs. | A person approves the real action
Breaks: A false letter can still cause a wrong meeting proposal. The design makes the harm small, it does not end every trick.
Remember:
- Rule of Two: without a person, an agent may do two of these at most: read foreign text, see private data, send or change.
- Sending is more than email. Loading an image or opening a link can also carry data out.
- Test if a forbidden action happened, not if the model said something strange.
Quiz: 43

@@ 23 | Tracing, evaluation and cost control for an agent
Simple: An agent can say "done" although nothing was done, and no error appears. So look at the real result, for example in the database. Run each test several times, because one success can be luck. And check the limits for steps, time and money before each call.
Like: The courier says "delivered"
- bike > message-circle | A courier tells you: "Your parcel is delivered." | The final text of the agent
- eye* > mailbox | You open the mailbox and look for yourself. | Check the state: is there one refund of 15.00?
- check check x! | The first two parcels arrive, the third does not. One success is no proof. | Run each case several times
- wallet > coins* | The courier gets money for one trip, not your whole wallet. | A budget for each run
Remember:
- If a task works in 80% of the runs, three runs in a row all work only about 51% of the time.
- Do not demand one exact path, because several can be right. Forbid the wrong steps with rules in code.
- Compare the cost per solved case. A cheaper model that solves less can cost more.
Quiz: 44
