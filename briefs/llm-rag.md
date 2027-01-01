@@ 0 | How an LLM works, for engineers
Simple: A language model is a program that learned from huge amounts of text. It does one thing: it guesses the next small piece of text, adds it, and guesses again. It remembers nothing between two requests. So the app must send the whole conversation again each time.
Like: A storyteller without a memory
- user > message-circle | A storyteller continues any text that you begin, one word after another. | The model predicts the next token, adds it and repeats
- door-closed user~ | You go out and come back. The storyteller does not know you any more. | Each API call starts from zero (stateless)
- files > user* | So you hand over notes of everything that was said, every time. | The app sends all earlier messages again
- book! link-2! | You ask for a source. The storyteller names a book that sounds right and does not exist. | Hallucination: likely text, not looked-up facts
Remember:
- A token is a piece of text, often about 4 characters of English. Tokens decide cost, speed and limits.
- Long chats get slower and cost more, because the whole history is sent again.
- The model writes what is likely, not what is true. Give it sources and check its output.
Quiz: 4

@@ 1 | Prompting and structured output
Simple: A model works only with what you write down. A good request names the task, the needed facts, the rules and a few examples. If a program reads the answer, also give the model a fixed form to fill in, and check what comes back.
Like: A note for the new helper in the post room
- sticky-note > circle-help! | The note says "Sort the letters". The helper has to guess what you want. | A vague prompt leaves gaps
- clipboard-list mail > user* | A better note has the goal, two sorted examples, and "Not sure? Put it in OTHER". | Task, rules, examples and a way out
- table > eye check* | The helper fills in a form with fixed boxes. You still read what is in them. | Output that follows a schema, then validation in code
Remember:
- Say what to do when the model is unsure, for example answer "other".
- A correct shape can still hold a wrong value, so validate every answer in your code.
- Treat prompts like code: keep versions, and test each change on a fixed set of examples.
Quiz: none

@@ 2 | Embeddings and vector search
Simple: People say the same thing in different words. A special model turns each text into a list of numbers, a vector, like a position on a map. Texts with similar meaning lie close together. So a search can find the right text even if no word is the same.
Like: A market where similar things stand together
- umbrella shirt > map | Each seller gets a place by what they sell. Raincoats stand near umbrellas. | An embedding: a position that depends on meaning
- user > map-pin* umbrella | You want "something against rain". You go to that corner and look at the nearest stalls. | Search for the vectors nearest to the question
- tag=A-4032 > circle-help! | You ask for article A-4032. A code says nothing about the kind of thing, so the map does not help. | Exact codes need keyword search
Breaks: A market has two directions. A vector can have 1,536 numbers, so nobody can draw this map.
Remember:
- Use the same model for documents and questions. If you change it, embed everything again.
- Vectors find meaning. Keyword search finds codes, rare names and numbers. Combine both.
- 1 million vectors with 1,536 numbers need about 6 GB. Fewer bits per number make them smaller.
Quiz: 1, 2, 9

@@ 3 | RAG, step by step
Simple: A model does not know your private or newest documents. So the app first searches for the right pages, puts them into the request, and asks the model to answer from them. This is called RAG. New knowledge needs no training, and the answer can name its source.
Like: An exam where you may use your notes
- scissors > library | Before the exam, you cut your notes into short sections and put them in order. | Before any question: read the files, cut them into chunks, embed and store them
- search > file-text* | A question comes. You look for the few sections that fit. | Retrieve the nearest chunks, then sort them again with more care (rerank)
- file-text > pencil* | You write the answer from these sections and add the page number. | The model answers from the sources and cites them
- file-text! > pencil! | You took the wrong section. Now even good writing gives a wrong answer. | The right chunk was not retrieved
Remember:
- When an answer is wrong, ask first if the right text was found. That shows which half to repair.
- Filter by the user's access rights inside the search. A prompt cannot hide what the model has read.
- RAG is for knowledge that changes. Fine-tuning, which is extra training, is for a fixed style, format or narrow task.
Quiz: 0, 5, 6

@@ 4 | Evaluating LLM applications
Simple: One good answer proves nothing. Collect real questions together with the facts you expect in the answers. Run them after each change and compare with the old version. Measure the search and the writing separately, so that you know which of them got worse.
Like: A restaurant tests a new soup
- chef-hat > soup | The cook tastes the new soup once and says: "Good." | "It looked good when I tried it"
- users > clipboard-list* | Then the same 50 guests taste the old and the new soup and fill in a card. | A fixed set of 50 to 100 real questions
- wheat cooking-pot | The card asks about the ingredients and about the cooking, one by one. | Retrieval and generation are measured separately
- user-x > pen-line | Later a guest complains. The complaint becomes a new line on the card. | Each failure in production joins the set
Remember:
- Include questions that cannot be answered. The bot must learn to say so, and you must test it.
- Check with code first. A model as judge can prefer long answers or the first option.
- Faithful means that every claim in the answer is supported by the sources.
Quiz: 7, 10

@@ 5 | Machine learning basics you will be asked
Simple: In machine learning, a program learns from examples. It makes a guess, measures the error and corrects itself a little, many times. The danger is that it only learns these examples by heart. So you test it on data that it has never seen.
Like: A student and the old exam papers
- book-open > pencil | A student solves exercises and corrects the mistakes after each one. | Training: predict, measure the error (loss), correct the learned numbers (weights)
- file-text=old check* | The old exam goes perfectly, because the student knows all its answers by heart. | Overfitting: very good on the training data
- file-text=new x! | The real exam has new questions, and the student fails. | Much worse on the validation data
- eye > file-text! | If the exam paper leaks before the day, a good mark says nothing. | Data leakage makes the score too good
Remember:
- Use three sets: training to learn, validation to choose settings, test once at the end.
- Accuracy can lie. If 2% of payments are fraud, a model that never warns is right 98% of the time.
- Precision asks how many alarms were right. Recall asks how many real cases were found.
Quiz: 11, 12

@@ 6 | Tokens and sampling, worked by hand
Simple: A model does not see letters. It sees tokens, small pieces of text that each have a number. For every step it gives each piece a chance to come next, and one of them is picked. A setting called temperature decides how often unlikely pieces win.
Like: A raffle for the next word
- ticket* ticket ticket~ > hand | "Delhi" has 66 of 100 tickets, "Mumbai" 24, "Pune" 9 and "banana" 1. One is drawn. | Softmax turns scores into probabilities
- ticket ticket ticket! | The tickets are spread more evenly. Now "banana" has 6 and wins more often. | A higher temperature
- scissors > ticket* ticket | Before the draw, all tickets of the least likely words are taken out. | Top-p keeps only the likeliest tokens
Remember:
- A word the tokenizer never saw is split into known smaller pieces, so it costs more tokens.
- Temperature controls variety, not correctness. If the wrong word scores best, 0 still gives the wrong word.
- Check why the output stopped. At the token limit, JSON is cut off and cannot be read.
Quiz: 8, 14, 15

@@ 7 | Attention, positions and the KV cache
Simple: The word "it" means nothing alone. To understand a word, a chat model looks back at the earlier words and takes more from those that fit best. This is called attention. The model keeps its notes on the earlier words in memory, so that it does not prepare them again for each new word.
Like: A detective asks the witnesses
- circle-help > id-card id-card* id-card~ | A detective has a question and compares it with what each witness knows about. | The query is compared with the key of each token
- message-square* message-square~ > lightbulb | The best witness counts most, the others less. Together they give the answer. | Attention weights mix the values
- notebook-pen* > archive! | All statements are kept in a file, so nobody is asked twice. The file grows with each witness. | The KV cache saves work and fills memory
Breaks: A detective can ignore a witness, but in the model every earlier token gets some weight. A detective also knows who spoke first. Attention alone does not know the order, so the model adds the position of each token.
Remember:
- In training, a mask hides the later words. Without it, the model could copy the answer.
- Reading the prompt decides the wait for the first word. After that, one token comes at a time.
- A model that fits into memory can still run out of it, because long chats and many users fill the cache.
Quiz: 16, 17, 18

@@ 8 | Build a small RAG system from scratch
Simple: A bot that answers from your own texts can be one short program. It cuts the texts into sentences, compares each one with the question, and puts the best ones into the prompt. Write it once by hand, and larger tools become easier to understand.
Like: The whole program in four steps
- files > scissors | Cut three help texts into single sentences. Each sentence is one chunk.
- circle-help > calculator | Count the words in the question and in each sentence, and compare the counts.
- file-text* file-text~ | Keep at most the two best sentences, and only those above a minimum score.
- file-text > bot | Put them into the prompt with the rule: "Answer only from the sources."
Breaks: Counting words does not find meaning. "Get my money back" does not find the sentence about refunds. A real embedding model closes this gap.
Remember:
- If nothing is similar enough, answer "I could not find this" and do not let the model guess.
- Cosine says how similar two vectors are. It compares direction, not length. At length 1, the dot product gives the same.
- With millions of chunks you need an index (HNSW is one), which compares only a few. It is fast, but can miss the best chunk.
Quiz: 19, 20

@@ 9 | Chunking and advanced RAG
Simple: Before a search, long documents are cut into pieces. A bad cut separates a sentence from the words that explain it. Good pieces follow headings and paragraphs and carry the name of their document. Get this right first, before you try clever search methods.
Like: Cooking from a cookbook in pieces
- book-open scissors > file! file! | Someone cuts a cookbook every 20 lines. One piece says: "Bake it for 30 minutes." Bake what? | Chunks of fixed size lose their context
- cake tag > file-text* | Better: one card for each step, with the name of the cake at the top. | Cut by structure and add the document's name
- file-text* > book-open | You find the right card quickly, and then you open the whole recipe. | Parent-child: search small pieces, send the larger section
Remember:
- Open ten chunks and read them before you tune anything. Broken text cannot be repaired later.
- More chunks are not always better. Keep few, and put the best evidence first or last.
- Complete the question before the search. "And for students?" finds little without the chat before it.
Quiz: 21

@@ 10 | Evaluation metrics computed by hand
Simple: To compare two searches, you need numbers. Recall asks how many of the needed texts were found. Precision asks how many of the results were really needed. Both come from one short list, and you can work them out by hand.
Like: Five results, three needed texts
- file-text=A file-text=C file-text=F | Three texts are needed to answer the question: A, C and F.
- search > files=B,A,D,C,E | The search returns five texts in this order: B, A, D, C, E.
- file-text*=A,C file-text!=F | Recall: 2 of the 3 needed texts were found. That is 0.67. F is missing.
- file-text*=A,C files~=B,D,E | Precision: 2 of the 5 results were needed. That is 0.40.
Remember:
- For RAG, look at recall first. If the needed text was not found, nothing later can help.
- An answer can follow its source exactly and still be wrong, because the source is outdated.
- On 50 questions, a rise from 70% to 76% is only 3 answers. That could be luck.
Quiz: 22, 23

@@ 11 | Classic models and metrics interviewers still ask
Simple: Not every problem needs a language model. For tables with numbers and categories, smaller classic models are cheaper, faster and easier to test. For each one, know the idea, one good use and one weakness. Then choose a measure that fits the cost of the mistakes.
Like: Guess the weight of the cake
- user cake~ > cake=? | One person has seen only a few cakes, guesses the weight of this one from them, and is far off. | One decision tree (a chain of yes/no questions) learns its examples by heart: overfitting
- users users > scale* | Then many people guess, and each has seen other cakes. In the average, odd guesses matter less. | Bagging: many trees on random samples, as in a random forest
- user > user > target* | In another team, one person guesses and the next corrects the error that is left. | Boosting: each new tree corrects the errors so far
Remember:
- For tables, start with gradient boosting or logistic regression, not with a language model.
- Split the data first. Then learn averages and scales from the training part only.
- RMSE and MAE measure errors in predicted numbers. Choose RMSE when big errors are very bad, MAE when strange values should not dominate.
Quiz: 13

@@ 12 | Choosing a model, and modern model types
Simple: Nobody can name the best model without knowing the task. Write down about 50 real cases and try a strong model first. If it passes, try smaller ones on the same cases. Take the cheapest one that still passes.
Like: Which vehicle for the deliveries?
- truck* > list-checks | You have ten typical deliveries. First you test the big truck: can they be done at all? | A strong model shows if the task is possible
- car bike > list-checks | Then a car and a bike try the same ten deliveries. | Smaller models on the same test cases
- bike* > piggy-bank | The bike manages all ten and costs least, so you take the bike. | The cheapest model that passes
Breaks: A bike stays the same. A provider can move a model name to a newer version, so name the exact version in your code.
Remember:
- Ask first: may data leave the company, how fast must it be, and which languages and inputs are needed?
- Reasoning models think before they answer. That costs time and tokens, so test if your task gains from it.
- In a mixture of experts, only a part works for each token, but memory must hold the whole model.
Quiz: none

@@ 14 | Document ingestion in practice
Simple: A bot can answer only from text that it can read. Real files are scans, broken tables and old versions. So check each file before you store it. After that, keep your copy in step with the source: changed rights, deleted files and new text.
Like: Moving a paper archive into a computer
- scan-line > circle-help! | Some pages are only photos. The computer finds almost no letters on them. | A scanned page needs text recognition (OCR)
- scissors > table! | A price table is cut in two. The second half has lost its column names. | Repeat the header with each piece of a table
- trash-2 > archive! | The office throws away an old rule. Your copy still gives it as an answer. | The sync must also delete
- list-checks! > hand* | One day the office list is empty. You stop and ask, and do not clear the archive. | Refuse a run that deletes too much, and send an alert
Remember:
- Never store a file silently. If a check fails, stop it and put it on a list for a person.
- Update in this order: access rights, deleted files, changed text. Then nobody keeps access that was removed.
- To read or cut the files in a new way, build a second index, compare both, and only then switch.
Quiz: 25, 26, 27

@@ 15 | Text-to-SQL and questions about numbers
Simple: "How many refunds in May?" stands in no document. Somebody has to count. So the model writes a database query in the language SQL, the database counts, and the model explains the result. The danger is a wrong number that looks right.
Like: Two orders and a wrong total
- user > pencil | The boss asks for the total sales. A helper writes down how to count. | The model writes SQL from the question
- receipt=500 receipt=300 | There are two orders, one for 500 and one for 300. The right total is 800. | The data in the orders table
- receipt!=500 receipt!=500 receipt=300 | The helper counts by item. The first order has two items, so it appears twice. | A join (linking two tables) repeats the order for each item (fan-out)
- calculator!=1300 | The result is 1300. It looks clean, and nobody notices the mistake. | The query runs without any error
Remember:
- The real protection is a database user that may only read. A rule in the prompt is not a protection.
- Show the filters or the SQL under each answer, so that a person can notice a wrong definition.
- To test a query, compare its result rows with a trusted query. Many different SQL texts are correct.
Quiz: 28, 29, 30

@@ 16 | AI system design round: a support assistant for a shop
Simple: A shop wants a bot for customer questions. The model is only one part of the design. First ask what the bot may do. Then let the model explain, let normal code decide by fixed rules, and give difficult cases to a person.
Like: The first day at the returns desk
- signpost > package | A sign at the door sends people to orders, to the rules, or to a person. | The router: a small model or classifier
- package > pen-line | A new helper hears a customer's wish and writes a proposal: "Take order 42 back." | The model proposes start_return(42)
- calendar > check* | The computer checks the date: delivered 12 days ago, and 30 days are allowed. | Code decides by the 30-day rule
- user! > user-check* | Another customer is angry. A colleague takes over and gets the whole story in writing. | Handover with the chat, a summary and the order
Remember:
- Begin with questions: what do customers ask, what may the bot do, and what counts as success?
- Take the customer's identity from the login, never from the chat.
- A closed chat is not always a solved one. Count the customers who come back within 3 days.
Quiz: 31, 32

@@ 17 | Responsible AI: privacy, fairness and disclosure
Simple: An AI product can do harm without any error message. Private words stay in places that everyone forgot, or one group of people gets worse help. So follow the data, measure each group, and decide where a trained person must have the last word.
Like: One private letter and its copies
- mail > copy | You send an office a private letter. Somebody makes a copy for the files. | The message is saved in the chat history
- copy copy copy | More copies go to a partner, into a log book and into a training folder. | Provider logs, traces and test data
- trash-2 copy! | You ask the office to destroy the letter. One copy is forgotten. | Deletion must reach every store, also the embeddings
- eraser > mail* | Next time, your name and number are covered before the letter goes out. | Mask personal details before the model call
Remember:
- An average can hide a problem. A bot with 78% right answers had 82% in English, but only 62% in Hindi.
- Tell users that they talk to a machine, what it can do, and how to reach a person.
- A person who approves 300 cases an hour is not a control. Measure how often reviewers disagree.
Quiz: 33

@@ 18 | A vector index from the inside: HNSW, IVF and PQ by hand
Simple: A search by meaning compares lists of numbers, called vectors. With millions of them, comparing your question with every one takes too long. An index looks at only a small part. That is fast, but it can miss the nearest one. Settings decide how much it looks at.
Like: Asking your way from house to house
- house=9 > house=6 house=5 | From 9 streets away, you hear of houses at 6 and 7. You go to 6, the nearer one, and from there to 5. | HNSW follows links to closer points
- house!=5 > ban | From here, every known way leads farther off. You stop, but a nearer house exists. | A local minimum: the true neighbour is missed
- notebook-pen house=7 > house*=1 | If you also wrote down the house at 7, you now go there, and it leads you to the one at 1. | A higher ef_search remembers more candidates
Remember:
- IVF sorts vectors into groups and opens only the nearest. Build it after loading data, not on an empty table.
- PQ stores short codes in place of long vectors. They are rough, so check the best 100 with the originals.
- How much an index misses depends on your data too. Compare it with an exact search on your own questions.
Quiz: 34, 35, 37

@@ 19 | Keyword, hybrid and reranking by hand
Simple: Reading ten million texts with care takes too long. So you search in stages. Two quick searches, one by words and one by meaning, collect about 80 candidates. Then a slower model reads each of them together with the question and keeps the best five.
Like: One job and thousands of letters
- files > search | Thousands apply for a job. One helper picks the letters with the exact name of the skill. | Keyword search (BM25)
- files > lightbulb | A second helper picks letters that describe the skill in other words. | Vector search by meaning
- list-ordered merge list-ordered | Each helper has a ranked list. You join them by place, because their points do not compare. | Reciprocal rank fusion
- glasses > file-text* | The boss reads only these few letters, slowly and with care. | The reranker reads question and chunk together
Breaks: A boss can ask for more letters. A reranker can never find what the first two searches missed.
Remember:
- In keyword search, rare words count more, repeating helps less and less, and long texts lose points.
- Write down the place of the right text after each stage. Then you see which stage lost it.
- For known codes use a rule: an exact match comes first.
Quiz: 3, 38, 39

@@ 20 | Hallucination and retrieval failure: find the guilty stage
Simple: A model must always write a next word. If the facts are missing, it often writes what is usual in such texts. But many wrong answers begin earlier, in the files or in the search. So check the steps in order and repair the first one that failed.
Like: The wrong book in the parcel
- package! > user | A customer opens a parcel with the wrong book and blames the driver. | "The bot hallucinates", says the user
- store > warehouse > truck | You follow the way from the start: order, shelf, packing table, driver. | Source, parsing, index, search, cut, model
- warehouse! > truck~ | The book stood on the wrong shelf. The driver only brought what was packed. | Repair the first stage that failed
Breaks: A driver with no parcel brings nothing. A model without the right text often still writes an answer.
Remember:
- Put the right text into the prompt by hand. If the answer becomes right, the fault lies before the model.
- A link beside a sentence proves nothing. Check that the source really says it.
- Stricter rules bring fewer inventions and more needless refusals. Measure both.
Quiz: 40, 41

@@ 21 | Full design: a RAG service for 20,000 employees
Simple: 20,000 employees ask questions about a million documents. Size is not the hard part. Each person may read only some of the documents, and these rights change. So the service checks the rights twice. If it cannot check them, it gives no answer from the documents.
Like: A library with closed rooms
- id-card > door-open door-closed! | A reader asks for books on a subject. The librarian checks the card and searches only the open rooms. | The search is filtered by the user's groups
- phone-call book > check* | Before handing over five books, the librarian calls the owners: "Is this still allowed?" | The final documents are checked at the source
- phone-off > book! | The phone is dead. The librarian hands out nothing. | If the rights system is down, fail closed
Remember:
- Write all pieces of a new version first, then switch at once. Nobody ever sees half a document.
- If the reranker fails, use the merged order. If the rights check fails, answer nothing from documents.
- Calculate before you add servers. In this design, the whole search index fits into one machine.
Quiz: 42, 43
