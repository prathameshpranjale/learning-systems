@@ 0 | The transformer block, piece by piece
Simple: A word gets its full meaning from the words around it. So a language model cuts a text into small pieces, tokens, and turns each into a list of numbers. Many blocks then work on these lists, one after another. In each block the tokens first share information. Then each one is processed alone.
Like: Witnesses who complete their cards
- users > message-circle* | Some witnesses sit together. Each one listens to the others to understand more. | Attention: the only part where tokens exchange information
- user brain* | Then each witness thinks alone at a quiet desk. | Feed-forward: works on each token alone
- file-text plus* | After each step they add something to their card. They do not start a new one. | Residual connection: each part adds a change to its input
- door-open > door-open | In the next room the same two steps start again. | The next block: same structure, different weights (learned numbers)
Breaks: The cards of the witnesses get longer. In a model, the list of numbers for each token keeps its length, and only the values change.
Remember:
- Attention moves information between tokens. Feed-forward works inside each token and holds most of the weights.
- Attention heads (parts that look side by side) share out the same numbers. With a fixed vector size, more heads do not add weights.
- Number of weights (parameters) times bytes for each gives their memory. 8 billion at 2 bytes need 16 GB. The cache comes on top.
Quiz: 0, 2, 3

@@ 1 | Encoder models: BERT and its family
Simple: Some models do not write. They read a whole text at once and give back numbers about it: a label, a score, or a list of numbers that stands for the meaning. Such a model is called an encoder. It is often small and fast, so it can sort, search and filter huge amounts of text.
Like: A clerk in the post room
- file-text eraser* > brain | A new clerk practises with old letters. Some words are covered and must be guessed. | Training: BERT guesses hidden tokens from both sides
- eye > file-text* | At work, the clerk looks at the whole letter before deciding anything. | Every token may look left and right
- file-text > stamp* | Then the letter gets one stamp: complaint, order or spam. The clerk writes no answer. | A small layer turns the vector into a label
Breaks: A clerk notices when a letter goes on. The original BERT reads 512 tokens, and the library may cut off the rest without an error.
Remember:
- Choose an encoder when the output is a label, a score or a vector, and the volume is high.
- To search millions of texts, compare stored vectors first. Then let a slower model read query and text together for the best 100.
- Raw BERT vectors are poor for comparing sentences. Take a model that was trained on pairs of similar texts.
Quiz: 4, 5, 6

@@ 2 | Decoder models: how GPT-style models work
Simple: A chat model has one job. It looks at the text so far and gives a probability for every possible next piece of text. One piece is chosen and added to the end, and the model starts again. Chat, code and translation all come from repeating this step.
Like: Finishing a letter for a friend
- eye > file-text | Your friend hands you a half-written letter. You read all of it first. | Prefill: the model reads the whole prompt at once
- notebook-pen* | You take notes, so that you need not start from the top for every word. | The cache keeps the notes on old tokens, called keys and values
- pencil > file-text* | You add one word, look again, and add the next one. | Decode: one pass for each new token
- file-text!=word > file-text~ | One wrong word early on, and the rest of the letter goes in a wrong direction. | The model continues from its own choices
Remember:
- The training label is the next token of the same text. So any text is an exercise, and nobody has to label it.
- A training loss (error) near zero within minutes is a warning. The model probably copies its input.
- Reading the prompt is limited by computing power. Writing token by token is limited by memory speed.
Quiz: 7, 8, 9

@@ 3 | Encoder-decoder models, and how to choose
Simple: Some tasks turn one finished thing into another, such as speech into text or English into French. For this, a model can have two halves. The first half reads the whole input. The second half writes the result piece by piece, and looks back at the input for every piece.
Like: A translator with the original on the desk
- eye > book-open=English | The translator first reads the whole page in English. | The encoder reads the source once
- pencil > file-text*=French | Then the French text grows word by word on a new sheet. | The decoder writes one token after another
- file-text > eye* > book-open | Before each word, the translator looks at the right place in the original. | Cross-attention: the new text asks, the source answers
Breaks: A translator stops at an empty page. A speech model may write a fluent sentence for silence, although nobody said anything.
Remember:
- In cross-attention, the queries (questions) come from the text being written. The keys and values (answers) come from the source.
- The source is known from the start, so cross-attention needs no causal mask (hiding later words), and its cache stays fixed.
- Choose by the output: a label needs an encoder, free text a decoder, one fixed conversion often an encoder-decoder.
Quiz: 10, 11

@@ 4 | Inside a modern decoder
Simple: Chat models still follow the same basic plan as in 2019, but some parts have changed. One important change saves memory. A model keeps notes about every piece of text it has read, called the cache. In newer models several parts share these notes, so more users and longer texts fit.
Like: Students who share their notes
- users > notebook-pen notebook-pen notebook-pen | In a class, every student keeps a full set of notes. The shelf is soon full. | Multi-head: each query head has its own keys and values
- users > notebook-pen* | Now four students share one set. Each still asks different questions. | Grouped-query: 4 query heads use one KV head
- file-text~ file-text~ > file-text* file-text* | Some classes also keep only the newest pages. | Sliding window: a layer looks back at the last tokens only
Breaks: Sharing is not free. If all heads share one set, the quality can drop. With a window, exact details from far back can get lost.
Remember:
- Two models of the same size can need very different caches. Compare KV heads (sets of notes), layers and window before you switch.
- A mixture of experts computes with a few of its weights per token, but all of them must fit in memory.
- The maximum context in the config says what a model accepts, not how well it uses it. Test with your own long texts.
Quiz: 12, 13

@@ 5 | How a model is made: from raw text to a chat model
Simple: A chat model is trained in stages. First it learns to continue text, from a huge amount of it. Then it sees examples of good answers. After that, it learns from pairs where one answer was marked as better. Each stage adds something different, so each weakness has its own fix.
Like: From reader to good shop assistant
- book > brain | Someone has read a whole library. Asked a question, this person only goes on talking. | Pre-training gives a base model that continues text
- clipboard-list > message-circle* | A colleague shows many examples of good answers to customers. | Supervised fine-tuning (SFT)
- message-square* message-square! | For two polite answers, the boss says which one is better. | Preference tuning, for example DPO
- user* > sprout | Later, the assistant teaches a beginner. | Distillation: a small model learns from a large one
Breaks: A person learns a new product from one leaflet. For a model, fine-tuning is a poor way to add facts. Let it look them up instead (RAG).
Remember:
- If a model continues your question instead of answering it, you have a base model. Take the instruct version.
- For a fixed training budget, model and text should grow together: twice the size, twice the text.
- If the content is right but the tone or format is wrong, try the prompt first, and then examples of good answers.
Quiz: 14, 15

@@ 6 | Training at scale: many GPUs, one model
Simple: A model consists of billions of learned numbers, called weights. To train it, a computer needs about eight times as much memory as to use it. One graphics processor (GPU) is too small and too slow for that. So many GPUs share the work, and there are several ways to divide it.
Like: A long hike with heavy gear
- backpack! backpack! backpack! | Every hiker carries a tent, a stove and all the pans. It is too heavy. | Data parallel: every GPU holds the whole model
- tent* fuel* cooking-pot* | They divide the gear, and hand it over when somebody needs it. | FSDP: each GPU stores a part of all training states
- footprints person-standing! | One hiker cannot go on, and the whole group has to stop. | Training is synchronous: one failure stops all GPUs
- undo-2 > tent*=camp | They go back to the last camp, and not to the start. | A checkpoint: the saved state of the run
Breaks: Hikers hand over a pan now and then. GPUs collect the pieces again for every layer, so they need a good network.
Remember:
- Count about 16 bytes per weight for training with Adam, a common method to change weights, and 2 bytes for using the model in 16 bits.
- Each interruption loses on average half the time between two checkpoints. So save often.
- Save checkpoints outside the machine, and test the restore before the long run.
Quiz: 16, 17, 18

@@ 7 | Serving at scale: speed, memory and capacity
Simple: Many people ask one model at the same time. Each of them wants a quick first word and then a steady flow of text. Working on many answers together uses the machine better, but makes each single answer slower. You have to find the balance, and calculate how many machines you need.
Like: One coffee bar, many guests
- user!=40_cups > users~ | A guest orders 40 cups for an office. Everybody else stands there and gets nothing. | A long prompt freezes the answers that are running
- coffee=big coffee*=others coffee=big | Now the bar makes a few cups of the big order, then some for the others, and so on. | Chunked prefill: long prompts are processed in pieces
- users users > door-closed* | When the line is too long, new guests hear at once that they should come later. | Refuse early with status 429, before the first token
Breaks: A coffee bar makes cup after cup. A graphics processor (GPU) works on many answers in the same step, and that is why batching pays.
Remember:
- Judge a server by goodput: the requests that meet your time limits. Many tokens per second can hide long waits.
- Requests at the same time, divided by the seconds per request, give the requests per second. Keep some of it free.
- GPU usage is near 100% even with a small batch. Scale on waiting requests and cache usage.
Quiz: 19, 20, 21

@@ 8 | Design round: an LLM for one million users
Simple: An interviewer asks how you would run a chat assistant for one million people a day. Nobody expects a perfect drawing. They want to see an order: ask what is needed, turn it into numbers, draw the parts, and say what happens when something breaks. The numbers below are assumptions for practice.
Like: From one million people to a number of machines
- users=1M > mail=x10 | One million people send ten messages a day. That makes 10 million messages.
- clock > trending-up*=463/s | The average is 116 per second. For the busy time we plan four times as much.
- server!=224_GPUs | If the large model answers everything, we need 224 GPUs (graphics processors).
- signpost > server*=132_GPUs | If a small model takes the easy 60% of the messages, 132 GPUs are enough.
Remember:
- Sending easy requests to a small model is the largest saving here. Then ask how you know that a request is easy.
- Give each customer a separate queue and a limit in tokens, so that one company cannot block all others.
- Limit retries. If every client repeats a failed request three times, the load can become four times as high.
Quiz: none

@@ 10 | The training loop, step by step, and why each part exists
Simple: A model learns by repeating one small round hundreds of thousands of times. It guesses the next piece of text and measures how wrong the guess was. Then it finds out how each of its numbers influenced the error. Only the last step changes these numbers, and only a little.
Like: An archer adjusts the sight
- move-right > target! | The archer shoots and measures how far the arrow misses. | Forward pass and loss: how wrong was the guess?
- ruler > compass* | The miss shows which screws on the bow to turn, and in which direction. | Backward pass: one gradient for each weight, which says how to change it
- wind! > hand* | One arrow flies far off in a storm. The archer limits the reaction to it. | Gradient clipping: a huge gradient gets shorter
- sliders-horizontal* | Now the screws turn a little, and the next arrow follows. | The optimizer step (AdamW) changes the weights
Breaks: An archer turns two or three screws. A large model changes billions of weights in every round.
Remember:
- A new model with random weights starts at a loss near ln(number of known tokens). If it is much higher, look for a bug.
- Test any training code like this: can the model learn ten examples by heart? If not, the loop has a bug.
- A checkpoint also needs the averages of the optimizer and the position in the data. Weights alone make the loss jump.
Quiz: 24, 25, 27

@@ 11 | BERT and GPT side by side: from the hidden word to the loss
Simple: BERT and GPT are built from the same kind of block, but they train with different exercises. BERT gets a sentence with a hidden word and may look at both sides of it. GPT sees only the words before and guesses the next one. So BERT is good at judging text, and GPT can write it.
Like: Two pupils, two kinds of homework
- file-text=the_car eraser*=? file-text=the_truck | The first pupil fills a gap: "the car ... the truck". Both sides give a hint. | BERT: a hidden token, and both directions are visible
- file-text=the_car > eye-off*=? | The second pupil covers the rest of the page and says the next word, again and again. | GPT: the future is hidden, and every position is a task
- tag* pencil* | Later, the first one sorts texts well. The second one writes them. | BERT gives vectors for a label, GPT gives the next token
Breaks: A pupil who can fill gaps can also write a letter. BERT does this badly, because it never trained on text that stops in the middle.
Remember:
- BERT is tested only at the chosen tokens, about 15% of the text. GPT learns at every position.
- In BERT, a new word changes the vectors of all earlier words, so a KV cache is of no use.
- For a new task, BERT needs a new small layer and labelled examples. GPT needs a new prompt.
Quiz: 28

@@ 12 | Mixture of experts from the inside: routing, active and total parameters
Simple: A larger model can know more, but it also has to calculate more. A mixture of experts stores many calculating parts, the experts, side by side and uses only a few of them for each piece of text. That saves calculating time. It does not save memory, because all of them must be ready.
Like: Eight people who estimate prices
- armchair > signpost* | Eight people estimate prices of old furniture. At the entrance, each chair is sent to two of them. | The router picks a few experts for each token
- user*=73% user=27% | Both name a price. One opinion counts more, and the two are mixed. | The scores of the router become mixing weights
- house=8_desks | All eight need a desk, because the next chair may go to anyone. | All experts must be in memory
- users! > user* | One of them is popular. A line grows there, and everybody waits for the result. | The busiest GPU decides the speed of the step
Breaks: Real people are specialists for a subject. A router often follows word types, punctuation or language more than school subjects.
Remember:
- Ask for two numbers. The total decides if the model fits in memory. The active part decides the computing per token.
- In a normal batch, the tokens choose different experts. So nearly every expert is read in every step.
- If one GPU is always full, count the tokens per expert and copy the popular experts to other GPUs.
Quiz: 29

@@ 13 | The KV cache life cycle: allocate, hit, miss, evict
Simple: A model keeps notes about the text it has read, so that it need not read it again. These notes, the cache, take a lot of memory. So the server cuts the memory into equal blocks. Requests with the same beginning share blocks, and old blocks go when space runs out.
Like: A print shop and its plates
- file-text > layers* | The shop makes a printing plate for each page of a booklet. That takes time. | Miss: the tokens are computed and fill new blocks
- layers* layers* plus=new | The next booklet starts with the same pages. Only its last page needs a new plate. | Hit: blocks with the same beginning are shared
- layers > archive | The job is done. The plates go on a shelf and can still be used. | Finished: the block is free, but can still be found
- layers* layers* trash-2! | The shelf is full. Plates of last pages go first, because hardly anybody shares them. | Eviction: the end of a request goes before its start
Breaks: A plate fits every booklet with this page. A block is stricter: it matches only if all the text before it is the same too.
Remember:
- Only full blocks can be shared. With 16 tokens per block, a common start of 40 tokens saves 32.
- Blocks are found by a fingerprint (hash) of their text. Add a secret value per customer. Otherwise speed reveals what others have sent.
- If the server often drops running requests and computes them again, you have let in too many at once.
Quiz: 30, 31

@@ 14 | What limits a GPU: calculating, reading, FlashAttention and fewer bits
Simple: A graphics processor (GPU) has two limits: how fast it calculates, and how fast it reads its memory. When a model reads a long question, calculating is the limit. When it writes an answer piece by piece, reading memory is the limit. Find out which one you hit before you buy or change anything.
Like: A bricklayer and a truck
- truck~ > hard-hat!=waits | The bricklayer is fast, but the truck brings bricks slowly. Most of the time nothing happens. | Decode with few users: memory speed is the limit
- truck > hard-hat* hard-hat* hard-hat* | Now one load of bricks serves many walls, and more people can work. | Batching: one read of the weights serves many requests
- truck truck > hard-hat!=busy | At another site there are bricks enough. Here a faster truck does not help. | Prefill of a long prompt: calculating is the limit
Breaks: Not everything comes in the shared load. Each request also has its own cache to read, so a larger batch helps less and less.
Remember:
- FlashAttention computes attention with less memory traffic and the same result. Twice the text is still four times the attention work.
- 4-bit weights save memory. They hardly speed up a long prompt, because the calculation still runs in 16 bits.
- A GPU usage of 99% only says that some program was running. It does not tell you which limit you hit.
Quiz: 32, 33

@@ 15 | Inside an inference server: one step at a time, and how it fails
Simple: A server for language models works in rounds. In each round it decides which requests take part, runs the model once, and hands out the new pieces of text. This loop explains most failures: long waits, answers that freeze, and work for people who have already left.
Like: A small bus that drives in circles
- user* user* bus | In every round, people who are already travelling keep their seats. | Running answers come first in each step
- users > bus=in_parts | A large group waits. It fills the seats that are left, in several rounds. | A long prompt is cut into pieces
- user-x! > repeat | Tired people go away and join the line again. Their old seats stay reserved. | Timeouts and retries: work for clients that have left
- bus > hand*=full | So the driver tells new people early that the bus is full. | Refuse early, and cancel work for closed connections
Breaks: A driver sees an empty seat. A server must check for closed connections, or it writes a long answer for nobody.
Remember:
- A small model can guess tokens in advance. The large model checks them, so the result is still that of the large model.
- A health check must send a real, short request and compare the answer. An open port proves only that the web part lives.
- Clients should retry once or twice at most, with growing and random waits. Otherwise overload feeds itself.
Quiz: 22, 34
