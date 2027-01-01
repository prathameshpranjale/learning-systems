# AI Engineering: LLMs and RAG
> How language models work, prompting, embeddings, vector search, RAG, and measuring quality.
@@lesson How an LLM works, for engineers
A large language model predicts the **next token** from the tokens before it. It adds that token to the input and repeats. Everything else is built around that loop.

```flow
Text > Tokens > Vectors > Transformer layers > Probabilities > Pick a token > Repeat
```

## Terms you must explain
- **Token**: a piece of text, often about 4 characters of English. Code and many Indian languages use more tokens per word. Tokens drive cost, speed and limits.
- **Context window**: the maximum tokens the model can consider at once. Input and output usually share it.
- **Transformer**: the architecture. **Self-attention** lets each token weigh itself and every earlier token, so "it" can be linked to the right noun.
- **Parameters**: the learned weights. "8B" means 8 billion.

## Sampling
| Setting | Effect |
|---|---|
| Temperature | Near 0: picks the likeliest tokens. Higher: more variety. |
| Top-p | Samples only from the smallest set of tokens whose probability adds up to p |
| Max tokens | Cuts the output. It does not make the model write shorter. |

Temperature 0 is **not a guarantee** of identical output, because of hardware and batching effects. Some newer models do not accept these settings at all.

## Why models hallucinate
They are trained to produce *likely* text, not to look facts up. Reduce it by supplying sources, asking for citations, allowing "I don't know", and checking the output. You cannot remove it completely.

## The model has no memory
Each API call is **stateless**. A chat app sends the earlier messages again every time. So long chats get slower and cost more, and you must trim or summarise them.

What the app really sends. Highlighted cells are new, and everything else is sent again:

```cells
Request 1: *system, *Q1
Request 2: system, Q1, *A1, *Q2
Request 3: system, Q1, A1, Q2, *A2, *Q3
```

## Training stages
**Pre-training** learns language from huge text. **Instruction tuning** teaches it to follow requests. **Preference tuning** (RLHF, DPO) moves it towards answers people prefer.

```tree
Raw text from the web, books and code
  Base model | after pre-training: continues text, does not follow orders well
    Instruction model | after instruction tuning: answers requests
      Chat model | after preference tuning: answers in the way people prefer
        Your own version | optional: your fine-tune on a narrow task
```

> Follow-up to expect: "What happens if you ask a base model a question?" It may continue with more questions, because a list of questions is likely text. Pick a model marked *instruct* or *chat* for an application.

```real
Where: A chat assistant in a bank app. The app sends the rules, the account context and the last messages on every turn, the model predicts the next token, and the text appears word by word.
Problem: In a long chat the assistant suddenly "forgets" that the customer asked for answers in Hindi. Nothing crashed. The history grew past the limit, and the app silently cut off the oldest messages, including that one.
Fix: Count tokens before each call, always keep the system rules and the last few turns, and replace older turns with a short summary. Store lasting choices such as the language in your database and add them to every request.
Problem: A user asks for a source, and the model invents a page title and a link that look perfect. A likely text and a true text look the same to the model.
Fix: Let the model cite only documents that your code supplied, by a short ID. Check in code that each cited ID was in the prompt, and remove or refuse any answer that cites something else.
Story: In Mata v. Avianca, lawyers filed court papers with judicial opinions that ChatGPT had made up. On 22 June 2023 a New York federal judge imposed a 5,000 dollar penalty. The court said using an AI tool is not improper in itself, but lawyers must check what they file. | https://www.reedsmith.com/our-insights/blogs/viewpoints/102ilzz/chatgpt-artificial-intelligence-tool-generates-fake-opinions/
```

@@lesson Prompting and structured output
## Parts of a good prompt
1. **Task**: one clear goal.
2. **Context**: facts the model cannot know.
3. **Rules**: format, length, and what to do when unsure.
4. **Examples**: two to five, covering edge cases (*few-shot*).
5. **Input**: clearly separated, for example inside tags.

```
Classify the support ticket into: billing, bug, other.
If it does not clearly fit, answer "other".

<example>
Ticket: I was charged twice. -> billing
</example>

<ticket>
{ticket_text}
</ticket>
```

- **System prompt**: role and rules set by the developer. **User message**: the request.
- **Chain of thought**: letting the model reason before answering helps on multi-step problems. *Reasoning models* do this themselves, at the cost of more tokens and time.

## Structured output
Programs need JSON, not prose. From weakest to strongest:

1. Ask for JSON in the prompt.
2. JSON mode: valid JSON, any shape.
3. **Schema-constrained output or tool calling**: follows your schema.

Always validate, for example with Pydantic. A correct shape can still hold a wrong value.

```graph
node LLM 0 0
node Validate 1 0
node Your app 2 0
node Fallback 1 1 bad
LLM -> Validate: JSON
Validate -> LLM: error text, once
Validate -> Your app: valid
Validate -> Fallback: still invalid
```

```python
from typing import Literal
from pydantic import BaseModel, Field

class Ticket(BaseModel):
    category: Literal["billing", "bug", "other"]   # a plain str would accept anything
    urgency: int = Field(ge=1, le=5)

ticket = Ticket.model_validate_json(reply)  # raises if invalid
```

## Treat prompts as code
Keep them in version control, test them on a fixed set of examples, and record which version and model produced each answer.

```real
Where: A courier company reads free-text delivery notes such as "ring twice, leave with the guard after 6" and turns each note into fields that the driver app can show: action, place and time.
Problem: The parser fails on a small share of notes. The model sometimes adds "Here is the JSON:" before the data, or writes `after 6` in a field that must hold a time. The driver sees an empty card.
Fix: Use schema-constrained output with a small schema, enums and `null` for missing values. Validate it, send the validation error back once, and after a second failure show the original note. Never leave the driver with nothing.
Story: LinkedIn described in April 2024 how its assistant asked the model for YAML to call internal tools. About 10% of the answers did not fit the schema. A parser that repairs common mistakes, plus hints in the prompt, brought errors down to about 0.01%. | https://www.linkedin.com/blog/engineering/generative-ai/musings-on-building-a-generative-ai-product
```

@@lesson Embeddings and vector search
An **embedding** turns text into a list of numbers, so that texts with similar meaning are close together. "How do I reset my password?" lands near "I forgot my login".

## Similarity
| Measure | Notes |
|---|---|
| Cosine | Compares direction. The common default. |
| Dot product | Same ranking as cosine when vectors are normalised, which means scaled to length 1 |
| Euclidean | Straight-line distance |

> You must embed documents and queries with the **same model**. If you change it, re-embed everything. Vectors from different models cannot be compared.

## Finding neighbours quickly
Comparing a query with every vector is exact but slow at scale. **Approximate nearest neighbour (ANN)** indexes trade a little accuracy for a lot of speed.

- **HNSW**: a layered graph. Fast with good recall, which means that it finds most of the true neighbours. It jumps around, so vectors and links should all be in memory.
- **IVF**: groups vectors into clusters and searches only the nearest few. Builds faster and reads whole lists, which suits a disk and compression. Needs tuning.

> Neither index makes the vectors smaller. With 1,536 dimensions a vector has 6,144 bytes, and HNSW links with `M` = 16 add only about 128. The big saving comes from **compressed vectors**, shown below and in the lesson A vector index from the inside.

IVF in a picture. The query is closest to cluster 2, so only its vectors are compared. If the true nearest vector sits just over the border in cluster 1, it is missed. Searching more clusters (`nprobe`) lowers that risk and costs time.

```cells
Cluster 1: v1, v4, v9, v11
Cluster 2 (searched): *v2, *v5, *v8, *v12
Cluster 3: v3, v6, v7, v10
```

## Choosing a store
| Option | Good for |
|---|---|
| FAISS | A library inside your process, experiments |
| Chroma | Prototypes and small apps |
| **pgvector** | You already use PostgreSQL and want SQL filters and transactions |
| Qdrant, Weaviate, Milvus, Pinecone | Dedicated search at larger scale |

For a small product, "pgvector in the database we already run" is a strong, practical answer.

## Memory estimate
1 million vectors × 1,536 dimensions × 4 bytes is about **6 GB**, before index overhead.

The next question is "how do you make it smaller?" Use fewer bits per number, or fewer dimensions:

```bars
1536 dims, 32-bit: 6.1 GB
1536 dims, 16-bit: 3.1 GB
1536 dims, 8-bit: 1.5 GB
512 dims, 32-bit: 2.0 GB
1536 dims, 1-bit: 0.2 GB
```

- 16-bit usually loses very little recall. In pgvector this is the `halfvec` type.
- 1-bit loses more, so systems fetch extra candidates with it and rescore them with the full vectors.
- You may cut dimensions only if the model was trained for it (*Matryoshka* embeddings). Normalise again after cutting.

## Where vector search is weak
Exact codes (`ERR_4032`), rare names and numbers. Keyword search (**BM25**) is good at those, so combine the two: **hybrid search**. The lesson Keyword, hybrid and reranking by hand calculates one example.

Negation is hard for both. "Covered" and "not covered" get similar vectors, and BM25 only counts words. A reranker or the final model has to read that detail.

## Embeddings outside RAG
The same search works for more than text questions:

- **Recommendations**: products near the one on the screen, or near the average of what a user viewed lately.
- **Duplicates**: support tickets or listings that say the same thing in other words.
- **Grouping**: cluster the vectors of 5,000 complaints, then read ten from each group.
- **Text to image**: a model trained on both puts a photo and its description close together.

For search and recommendations the usual design has two stages. A *two-tower* model embeds the user or query on one side and the items on the other, so item vectors can be prepared in advance. Then a slower ranking model orders the best few hundred.

```flow
Millions of items > Vector search: 500 > Remove sold out > Ranking model: 20 > Screen
```

```real
Where: The "similar items" row in a fashion app. Each product has a vector made from its title, description and photo, and the app shows the products whose vectors are closest to the one on the screen.
Problem: Shoppers who look at a red cotton kurta get ten nearly identical red kurtas, some sold out and some in the wrong size. Similar is not the same as useful, and the vector knows nothing about stock.
Fix: Use the vectors only to collect a few hundred candidates. Then filter by stock and size, rank with sales and price signals, and limit near copies so that the row stays varied. Measure clicks and purchases in an A/B test.
Story: Spotify wrote in March 2022 that its keyword search returned nothing for "electric cars climate impact", although good podcast episodes existed. It added vector search as one more source beside keyword search, and a final ranking model combines the candidates. | https://engineering.atspotify.com/2022/03/introducing-natural-language-search-for-podcast-episodes/
```

@@lesson RAG, step by step
**Retrieval-augmented generation**: find relevant text, put it in the prompt, and ask the model to answer from it. It gives fresh and private knowledge without training, plus sources to cite.

```flow
Documents > Parse > Chunk > Embed > Vector store
Question > Embed > Retrieve > Rerank > Prompt with sources > LLM > Answer + citations
```

The first line runs **offline** (ingestion). The second runs for each question.

## Chunking
- Too small: context is lost. Too large: the meaning is diluted and tokens are wasted.
- A common start is **300 to 800 tokens with 10 to 20% overlap**. Then measure.
- Split on structure (headings, paragraphs, functions) rather than blindly by length.
- Store metadata: source, title, page, date, **permissions**.

Chunks of 500 tokens with 50 tokens of overlap. A sentence that crosses the border at 500 is still complete in chunk 2:

```timeline
Chunk 1: 0-500 tokens 0 to 500
Chunk 2: 450-950 tokens 450 to 950
Chunk 3: 900-1400 tokens 900 to 1400
```

## Improving retrieval
| Technique | What it does |
|---|---|
| Hybrid search | Combines keywords and vectors, often merged with reciprocal rank fusion |
| **Reranking** | A cross-encoder rescores the top 50 and keeps the best 5. Often the biggest single gain. |
| Query rewriting | Turns "what about its price?" into a full question |
| Metadata filters | Limits by product, date or tenant |
| Parent-child | Search small chunks, give the model the larger section |

Why reranking is more accurate: the first search never lets a model see the question and the chunk together. A reranker does.

```flow
First search: question > Encoder > Vector > Compare with stored vectors
Reranker: question + chunk > Cross-encoder > One relevance score
```

## When the answer is wrong
First ask: **was the right chunk retrieved?**

- No: fix parsing, chunking, search or filters.
- Yes: fix the prompt, the number of chunks, their order, or the model.

```tree
The answer is wrong
  The right chunk was NOT retrieved
    It is not in the index | fix parsing or the sync job
    It was removed by a filter | fix metadata or rights
    It is ranked too low | hybrid search, reranking, chunk size
  The right chunk WAS retrieved
    The model ignored it | fewer chunks, better order, clearer rule
    The chunk is outdated | fix the data, not the model
    Text was cut off | check the context limit and the stop reason
```

This one question is the core of RAG debugging. Many problems start with badly parsed PDFs and tables.

## Permissions
Filter by the user's access rights **in the retrieval query**. Never rely on the prompt to hide documents. If the model has seen it, it can reveal it.

## RAG, long context or fine-tuning?
| Need | Choose |
|---|---|
| Knowledge that changes or is private | RAG |
| A few documents that fit in the window | Put them in the prompt, with prompt caching |
| A fixed style, format or narrow task | Fine-tuning |
| Live data or actions | Tool calling |

```real
Where: An HR assistant inside a company chat tool. An employee asks "how many days of paternity leave do I get?", and the bot finds the policy section, answers in two sentences and links to the page.
Problem: The bot gives the 2023 number, with a correct-looking citation. The old policy PDF is still in a shared folder, was indexed beside the new one, and matches the question slightly better.
Fix: Index only approved sources, store status and valid-from date with each chunk, and filter for the current version. Show the policy date next to the citation, so that readers can notice a stale answer themselves.
Problem: An intern asks about salary bands and receives a figure from a document meant for managers. The prompt said "do not share confidential data", but the text had already been retrieved.
Fix: Apply the reader's groups as a filter inside the search query, using the login session. Add an automated test that signs in as an intern and searches for a phrase that exists only in the restricted document.
```

@@lesson Evaluating LLM applications
"It looked good when I tried it" is not enough. Evaluation separates an AI engineer from someone who writes prompts.

## Build an evaluation set
Start with 50 to 100 real questions with expected answers or facts. Include edge cases and questions that **cannot** be answered. Add every production failure to it.

## Measure the parts separately
| Part | Metric | Question it answers |
|---|---|---|
| Retrieval | Recall@k | Is the needed chunk in the top k? |
| Retrieval | Precision@k, MRR | How much is relevant, and how high is it ranked? |
| Generation | **Faithfulness** | Is every claim supported by the sources? |
| Generation | Answer relevance | Does it answer the question? |
| System | p95 latency, cost, error rate | Can we run it? |

Three of these metrics sit on the three sides of one triangle. It tells you which part to blame:

```graph
node Question 0 1 user
node Chunks 1 0 store
node Answer 2 1
Question -> Chunks: chunks relevant?
Chunks -> Answer: faithful?
Answer -> Question: on topic?
```

Tools include Ragas, DeepEval, Langfuse and LangSmith.

## Ways to score
1. **Code checks**: exact match, valid schema, contains the right number. Cheap and reliable, so use them first.
2. **LLM as a judge**: another model scores with a clear rubric. It has biases: longer answers, the first option, its own style. Check it against human scores.
3. **Human review**: the reference, but slow.

## In production
```flow
Change prompt > Run evals in CI > Compare with baseline > Canary > Watch feedback > Add failures to evals
```

**CI** is the system that runs tests automatically for each change. A **canary** release gives the new version to a small share of users first.

Log the prompt version, model, retrieved chunk IDs, tokens, latency and user feedback. Mask personal data.

> Interview story: "Recall@5 was 62%. I added hybrid search and a reranker, which gave 85%, and correct answers rose from 70% to 83%." Use your own real numbers. A measured change is far better than a list of tools.

```real
Where: A travel site that lets users ask questions about hotels. The team keeps 200 real questions with expected facts and runs them on every prompt change, before any traveller sees the new version.
Problem: The new prompt scores higher offline, yet support tickets rise after release. The test set held clean English questions, while real users write half sentences, spelling mistakes and two questions in one message.
Fix: Sample real questions every week, remove personal data, and add the failures to the set. Report scores per type of question, release to 5% of users first, and compare complaints and handovers with the old version.
Story: In April 2025 OpenAI rolled back a GPT-4o update that had become too eager to please. Its offline evaluations and A/B tests had looked good, while some expert testers felt that something was slightly off. OpenAI said it had no evaluation that tracked this behaviour. | https://openai.com/index/expanding-on-sycophancy/
```

@@lesson Machine learning basics you will be asked
AI engineer interviews often open with ordinary machine learning. You do not need to derive formulas, but you must explain these ideas and compute a few numbers.

## Kinds of learning
| Type | Data | Example |
|---|---|---|
| Supervised | Inputs with correct answers (labels) | Spam or not spam, house price |
| Unsupervised | Inputs only | Group similar customers |
| Self-supervised | Labels made from the data itself | Predict the next token: how LLMs pre-train |
| Reinforcement | Rewards for actions | Game playing, preference tuning |

Supervised tasks split into **classification** (predict a category) and **regression** (predict a number).

## How a neural network learns
A neuron multiplies inputs by weights, adds a bias, and passes the result through a non-linear function. Without that function, many layers would collapse into one linear layer.

```flow
Predict > Loss > Gradients > Update weights > Repeat
```

One step by hand. The model is `y = w * x`, with w = 1, x = 2 and the correct answer 6:

1. Prediction: 1 × 2 = 2. Squared loss: (2 − 6)² = 16.
2. The **gradient** says how the loss changes when w grows a little: 2 × (2 − 6) × 2 = −16. It is negative, so a larger w makes the loss smaller.
3. With learning rate 0.1: w = 1 − 0.1 × (−16) = 2.6.
4. New prediction: 5.2. New loss: 0.64.

An LLM does the same with billions of weights. Its loss is **cross-entropy**: −ln(probability given to the correct token). If that token had probability 0.5 the loss is 0.69. At 0.01 it is 4.6.

- **Parameters** are learned (the weights). **Hyperparameters** are chosen by you (learning rate, number of layers, batch size).
- An **epoch** is one pass over the training data. A **batch** is the group of examples used for one update.

## Why three data sets
- **Training**: the model learns from it.
- **Validation**: you compare settings on it.
- **Test**: used once at the end, for an honest estimate.

If you keep tuning on the test set, it becomes a second validation set and its score is too optimistic.

**Cross-validation** is used when data is small. Split the data into k parts, train k times, and use a different part for validation each time. Then average the scores. Keep the test set outside all of it.

```cells
Round 1: *check, train, train, train, train
Round 2: train, *check, train, train, train
Round 3: train, train, *check, train, train
Round 4: train, train, train, *check, train
Round 5: train, train, train, train, *check
```

**Data leakage** means information that would not be available at prediction time gets into training. Common causes: computing the average for scaling before the split, the same customer in both sets, or a random split of time-ordered data. A score that looks too good is the usual sign. Prompts have the same problem: do not test on the examples you put in the prompt.

## Overfitting and underfitting
| | Training score | Validation score | Try |
|---|---|---|---|
| Underfitting (high bias) | Poor | Poor | Bigger model, better features, train longer |
| Good fit | Good | Close to training | Keep it |
| Overfitting (high variance) | Very good | Much worse | More data, regularisation, dropout, early stopping, simpler model |

**Regularisation** adds a penalty for large weights, so that the model stays simple. **Dropout** switches off random neurons during training. Both are explained in the lesson Classic models and metrics interviewers still ask.

Overfitting seen during training (example numbers). Training loss keeps falling, but validation loss turns up after epoch 3. **Early stopping** keeps the weights from epoch 3:

| Epoch | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Training loss | 2.1 | 1.4 | 0.9 | 0.5 | 0.3 |
| Validation loss | 2.2 | 1.6 | **1.3** | 1.5 | 1.9 |

## Accuracy can lie: a worked confusion matrix
1,000 payments, 20 of them fraud. The model flags 25, and 15 of those are really fraud.

| | Really fraud | Really fine |
|---|---|---|
| Flagged | 15 (true positive) | 10 (false positive) |
| Not flagged | 5 (false negative) | 970 (true negative) |

- **Accuracy** = (15 + 970) ÷ 1000 = 98.5%. But a model that never flags anything scores 98%.
- **Precision** = 15 ÷ 25 = 60%. Of those flagged, how many were right?
- **Recall** = 15 ÷ 20 = 75%. Of the real fraud, how much was found?
- **F1** = 2 × 0.60 × 0.75 ÷ (0.60 + 0.75) = 66.7%. The harmonic mean, so one weak value pulls it down.

Raise the decision threshold and precision usually rises while recall falls. Choose by the cost of each mistake: missing a disease is worse than a second test, so prefer recall. Deleting a real email is worse than seeing one spam, so prefer precision.

The trade-off with six payments, sorted by the model's score. There are three real frauds:

| Model score | 0.95 | 0.90 | 0.80 | 0.60 | 0.40 | 0.20 |
|---|---|---|---|---|---|---|
| Truth | fraud | fraud | fine | fraud | fine | fine |
| Flagged at 0.85 | **yes** | **yes** | no | no | no | no |
| Flagged at 0.50 | **yes** | **yes** | **yes** | **yes** | no | no |

- Threshold 0.85: precision 2 ÷ 2 = 100%, recall 2 ÷ 3 = 67%.
- Threshold 0.50: precision 3 ÷ 4 = 75%, recall 3 ÷ 3 = 100%.

> Follow-up to expect: "Where do you use this in an LLM project?" In routing, guardrails, ticket classification and retrieval. Each is a classifier, so measure it like one.

```real
Where: A UPI-style payment app scores every transfer for fraud in a few milliseconds. The model learned from past transfers that were later marked as fraud or fine, and a rule decides what to block.
Problem: The model catches 95% of the fraud in testing and far less in real life. One input was "number of complaints about the receiver", and in the training table this included complaints that arrived after the transfer.
Fix: Build each training row only from facts known at the moment of the transfer, split by date instead of at random, and ask of every strong feature "could we know this in time?" Then test on the most recent month.
Story: Researchers at Princeton collected 41 papers from 30 fields that had found data leakage. Together these errors affected 648 papers. In civil war prediction, complex models no longer clearly beat old logistic regression once the leaks were fixed. | https://reproducible.cs.princeton.edu/
```

@@lesson Tokens and sampling, worked by hand
## How a tokenizer is built: BPE
**Byte pair encoding** starts from single characters (or bytes) and repeatedly joins the most frequent neighbouring pair.

Toy training text: `cat` × 5, `cats` × 3, `hat` × 4, `rat` × 2.

| Step | Most frequent pair | Count | New token |
|---|---|---|---|
| 1 | a + t | 14 | `at` |
| 2 | c + at | 8 | `cat` |
| 3 | h + at | 4 | `hat` |

To tokenize a new word, apply the merges in the order they were learned. `chats` was never seen:

```cells
Start: c, h, a, t, s
Merge 1 (a + t): c, h, *at, s
Merge 2 (c + at): no match here
Merge 3 (h + at): c, *hat, s
```

The same steps as text:

```
c h a t s   ->   c h at s   ->   c hat s        3 tokens
```

So rare words become several pieces instead of an "unknown" token. Tokenizers that work on bytes can represent any text, including emoji and every script.

What follows from this:

- A model sees token numbers, not letters. That is one reason counting letters in a word is hard for it.
- Text that was rare in the tokenizer's training data, such as many non-English languages, IDs and long numbers, needs more tokens. So it costs more and fills the window faster.
- Each model family has its own tokenizer. Count tokens with the right one.
- Chat messages are joined with **special tokens** that mark roles. This is the *chat template*. Using the wrong template with a local model gives poor or endless output.

BPE is not the only method. WordPiece (used by BERT) chooses merges differently, and SentencePiece is a library that works on raw text, including spaces.

## From scores to a choice
For each step the model gives every token in its vocabulary a score, called a **logit**. **Softmax** turns scores into probabilities: raise e to each score, then divide by the sum. **Temperature** T divides the scores first.

Four candidate tokens with scores 4, 3, 2 and 0:

| Token | Score | T = 0.5 | T = 1 | T = 2 |
|---|---|---|---|---|
| Delhi | 4 | 86.7% | 65.7% | 47.4% |
| Mumbai | 3 | 11.7% | 24.2% | 28.7% |
| Pune | 2 | 1.6% | 8.9% | 17.4% |
| banana | 0 | 0.03% | 1.2% | 6.4% |

A low temperature sharpens the distribution. A high one flattens it, and look what happens to `banana`. Temperature 0 cannot be computed by dividing, so it is treated as "take the top token", called **greedy decoding**.

## Cutting off the tail
Using the T = 1 column:

- **Top-k, k = 3**: keep Delhi, Mumbai and Pune, then rescale to 66.5%, 24.5% and 9.0%.
- **Top-p, p = 0.85**: add from the top until the total reaches 0.85. Delhi and Mumbai give 0.899, so stop. Rescaled: 73.1% and 26.9%.
- With p = 0.90 the total 0.899 is just short, so Pune is included too.

Top-k always keeps the same number of tokens. Top-p adapts: it keeps few when the model is sure and many when it is not. That is why top-p is often preferred for open text.

| Task | Sensible start |
|---|---|
| Extraction, classification, SQL | Temperature 0 or close to it |
| Chat and explanations | Medium |
| Brainstorming | Higher, with top-p to remove nonsense |

> Common mistake: "temperature controls correctness". It controls variety. If the wrong token has the highest score, temperature 0 gives the wrong answer every time.

```viz sampling
```


## Stopping
Generation ends at the model's end token, at a **stop sequence** you gave, or at the max token limit. Always check the reason. If it was the limit, a JSON answer is cut off and will not parse.

```real
Where: A tutoring app uses two settings of one model: temperature near 0 for marking a maths answer, and a higher one for inventing five new practice questions about cricket scores and train times.
Problem: One day the marking tool gives the same answer 7 points in the morning and 9 in the afternoon. A developer had raised the temperature for the whole app to make the practice questions more varied.
Fix: Keep the settings per task in version control, next to the prompt. Log model, temperature and prompt version with each result, and run a small marking test many times to see how much the score moves.
Story: In August 2025 a compiler bug in Anthropic's serving system sometimes dropped the most likely token during approximate top-k selection. The team rolled back the change and moved to exact top-k. It wrote that its own evaluations had not shown the damage users reported. | https://www.anthropic.com/engineering/a-postmortem-of-three-recent-issues
```

@@lesson Attention, positions and the KV cache
## Attention with small numbers
The model is processing the last token of a three-token text. Every token has a **key** (what it offers) and a **value** (what it passes on). The current token has a **query** (what it looks for).

```
query q  = [1, 0, 1, 0]        d = 4 numbers, so the scale is sqrt(4) = 2

key k1 = [2, 0, 2, 0]    value v1 = [10, 0]
key k2 = [0, 2, 0, 2]    value v2 = [0, 10]
key k3 = [1, 1, 1, 1]    value v3 = [5, 5]
```

1. **Compare** with dot products: q·k1 = 4, q·k2 = 0, q·k3 = 2.
2. **Scale** by √d: 2, 0, 1.
3. **Softmax**: 0.665, 0.090, 0.245. These are the attention weights and they sum to 1.
4. **Mix the values**: 0.665 × [10, 0] + 0.090 × [0, 10] + 0.245 × [5, 5] = about **[7.9, 2.1]**.

The output leans towards v1, because k1 matched the query best. The whole formula is:

```
Attention(Q, K, V) = softmax(Q Kᵀ / sqrt(d)) V
```

**Why scale?** With many dimensions, dot products grow large. Softmax then puts almost all weight on one token, and gradients become tiny. Without the scale here, the weights would be 0.867, 0.016 and 0.117: already much sharper.

**Multi-head attention** runs several smaller attentions side by side, each with its own learned Q, K and V, and joins the results.

A transformer layer is attention, then a feed-forward network applied to each token. **Residual connections** (add the input back) and **normalisation** make deep stacks trainable.

One layer, repeated many times. Many current models put the normalisation before each part instead of after it:

```flow
Token vectors > Attention > Add input, normalise > Feed-forward > Add input, normalise > Next layer
```

## Position must be added
Plain attention treats its input as a set. "Dog bites man" and "man bites dog" would look the same. (A causal mask gives a weak hint of order, because later tokens see more.) So position is added: the original transformer added fixed sine and cosine patterns, BERT learned a vector for each position, and many current models use **RoPE**, which rotates queries and keys by an angle that depends on position. The score then depends on the *distance* between tokens.

## Three model families
| | Sees | Trained to | Good at | Example |
|---|---|---|---|---|
| Encoder only | Left and right | Fill in hidden tokens | Embeddings, classification, reranking | BERT |
| Decoder only | Left only (**causal mask**) | Predict the next token | Generation | GPT, Llama |
| Encoder-decoder | Encoder: all. Decoder: left + encoder | Turn one text into another | Translation, summaries | T5 |

The **causal mask** sets the scores of future tokens to minus infinity, so softmax gives them weight 0. Without it, a model in training could copy the answer from the next position.

Each row shows what that token may look at while the model reads "The cat sat down":

```cells
The: *The, hidden, hidden, hidden
cat: *The, *cat, hidden, hidden
sat: *The, *cat, *sat, hidden
down: *The, *cat, *sat, *down
```

## The KV cache
To generate token 501, the model needs the keys and values of the first 500 tokens. They do not change, so they are stored.

```flow
Prefill whole prompt > First token > Decode one token > Reuse cached K, V
```

- **Prefill** processes the prompt in parallel. It decides the time to first token.
- **Decode** produces one token at a time. It decides tokens per second.

An example request with a long prompt. The user waits through the whole prefill:

```timeline
unit ms
Server: 0-600 prefill the prompt; 600-2000 decode, one token at a time
User sees: 0-600! nothing yet; 600-2000 text appearing
```

The cache costs memory:

```
bytes per token = 2 (K and V) × layers × KV heads × head size × bytes per number
```

Example shape: 32 layers, 8 KV heads, head size 128, 16-bit numbers. That is 2 × 32 × 8 × 128 × 2 = 131,072 bytes, or **128 KiB per token**. An 8,192-token conversation needs **1 GiB**, for each user at the same time.

> This is why a model that "fits" on a GPU can still run out of memory with long prompts or many users. The usual next question is how to reduce it: shorter context, fewer KV heads (grouped-query attention, a design choice of the model), or a quantized cache.

Standard attention compares every token with every other, so doubling the prompt gives about four times the attention work in prefill.

```real
Where: A legal team pastes a 150-page contract into an assistant and asks ten questions about it. Every question needs the keys and values of the whole contract, so the cache decides both the speed and the cost.
Problem: On the company's own GPU server the first two users are served well, and the third gets an out-of-memory error or waits in a queue. The weights fit easily, but each long contract fills several gigabytes of cache.
Fix: Estimate cache per user before launch: bytes per token × context length × active users. Then limit the context, use a server that shares the cache of a common prefix, and retrieve only the relevant clauses instead of sending all 150 pages.
Story: The vLLM team wrote in June 2023 that earlier serving systems wasted 60% to 80% of KV cache memory through fragmentation and over-reservation. Storing the cache in small blocks cut the waste to under 4%. LMSYS halved the GPUs for that traffic. | https://vllm.ai/blog/2023-06-20-vllm
```

@@lesson Build a small RAG system from scratch
Writing RAG once without a framework makes every later question easier. This program uses only the Python standard library.

```python
import math, re
from collections import Counter

DOCS = {
    "refund.md": "Refunds are paid within 5 working days. A refund needs the order number.",
    "delivery.md": "Standard delivery takes 3 days. Express delivery takes 1 day.",
    "account.md": "To reset your password open Settings and choose Security.",
}

def embed(text):                       # toy: word counts, not meaning
    return Counter(re.findall(r"[a-z0-9]+", text.lower()))

def cosine(a, b):
    dot = sum(a[w] * b[w] for w in a)
    size = lambda v: math.sqrt(sum(x * x for x in v.values()))
    return dot / (size(a) * size(b)) if a and b else 0.0

index = []
for source, text in DOCS.items():
    for chunk in re.split(r"(?<=\.)\s+", text):      # one sentence = one chunk
        index.append((source, chunk, embed(chunk)))

def retrieve(question, k=2, min_score=0.2):
    q = embed(question)
    scored = [(cosine(q, vec), src, chunk) for src, chunk, vec in index]
    return [s for s in sorted(scored, reverse=True)[:k] if s[0] >= min_score]

def build_prompt(question, hits):
    sources = "\n".join(f"[{i}] ({src}) {chunk}" for i, (_, src, chunk) in enumerate(hits, 1))
    return (f"Answer only from the sources and cite them like [1].\n"
            f"If they do not contain the answer, say you do not know.\n\n"
            f"Sources:\n{sources}\n\nQuestion: {question}")

question = "How long does express delivery take?"
print(build_prompt(question, retrieve(question)))
```

Output:

```
Answer only from the sources and cite them like [1].
If they do not contain the answer, say you do not know.

Sources:
[1] (delivery.md) Express delivery takes 1 day.

Question: How long does express delivery take?
```

Send that prompt to any model and you have RAG.

## Where it breaks
`retrieve("How do I get my money back?")` returns an **empty list**. The right text says "refund" and shares no useful word with the question. That gap is what a real embedding model closes. Replace `embed` with a model call and store lists of floats. The rest keeps the same shape.

An empty result is also a feature. Below a minimum score, answer "I could not find this" instead of letting the model guess. The right threshold depends on the embedding model, so choose it from test data.

## Cosine similarity by hand
a = [3, 4] and b = [4, 3]:

- Dot product: 3×4 + 4×3 = 24.
- Lengths: √(9 + 16) = 5 for both.
- Cosine: 24 ÷ (5 × 5) = **0.96**, nearly the same direction.

Double b to [8, 6]. The dot product becomes 48, but the cosine is still 0.96, because cosine ignores length. If all vectors have length 1, the dot product **is** the cosine. That is why many systems normalise once and then use the faster dot product.

## From a loop to an index: HNSW
Our loop compares the question with every chunk. With 10 million chunks that is too slow. **HNSW** builds a graph in layers. The top layer has few points and long links. The bottom layer has every point and short links.

```flow
Enter top layer > Nearest neighbour > Go down > Search candidates > Top k
```

Think of a journey: motorway, then main road, then street.

Each search step moves to a closer point. When no neighbour is closer, it goes down one layer:

```graph
node A (top) 0 0
node F (top) 1 0
node F (middle) 1 1
node H (middle) 2 1
node H (base) 2 2
node I (base) 3 2
A (top) -> F (top): long jump
F (top) -> F (middle): go down
F (middle) -> H (middle): closer
H (middle) -> H (base): go down
H (base) -> I (base): nearest
```

| Setting | Meaning | Higher value |
|---|---|---|
| `M` | Links per point | Better recall, more memory |
| `ef_construction` | Candidates while building | Better graph, slower build |
| `ef_search` | Candidates while searching | Better recall, slower query |

The search is greedy, so it can miss a true neighbour. You measure this as **recall against an exact search** on a sample of queries.

> A trap with filters: if the index finds 40 candidates and only then removes those the user may not see, few or none may remain. Check how your database filters. pgvector has *iterative scans* that keep searching; they are on by default for HNSW from version 1.0, and must be switched on in 0.8.

What a Sales user gets when the filter runs too late:

```cells
Index returns 8: HR, HR, *Sales, HR, Legal, HR, *Sales, HR
Sales user gets 2: *Sales, *Sales
```

```real
Where: A college project group builds a question bot over 300 lecture notes. A plain list in memory with exact search answers in milliseconds, so the group needs no vector database for the demo.
Problem: The same loop is later used on 5 million product reviews, and each search takes seconds. After switching to HNSW with a city filter, many searches return only one or two reviews instead of ten.
Fix: Keep the exact search as a reference, build the index, and compare both on 200 real queries. Tune `ef_search`, check how the database applies filters, and split the data by city if almost every query uses that filter.
Story: Airbnb wrote in April 2025 that it compared HNSW and IVF for its home search. HNSW had slightly better recall, but frequent price and availability updates and map filters made it a poor fit. It chose IVF for the balance of speed and quality. | https://airbnb.tech/ai-ml/embedding-based-retrieval-for-airbnb-search/
```

@@lesson Chunking and advanced RAG
## Chunking strategies compared
| Strategy | How it cuts | Good | Weak |
|---|---|---|---|
| Fixed size | Every N tokens | Simple, fast | Cuts sentences and tables |
| Recursive | Paragraph, then line, then sentence, until it fits | Good general default | Knows only separators, not meaning |
| By structure | Headings, functions, clauses | Keeps units whole, gives good citations | Needs well-structured input |
| Semantic | Where the meaning of neighbouring sentences changes | Follows topics | Extra embedding cost, uneven sizes, not always better |
| Parent-child | Small pieces for search, large section for the model | Precise match plus context | Two levels to store |
| Contextual | Adds a short description of the document to each chunk before embedding | Fixes "it rose by 3%" with no subject | One model call per chunk |

**How many chunks?** With overlap, each new chunk moves forward by size − overlap. A 10,000-token document with 500-token chunks and 50 overlap: (10,000 − 50) ÷ (500 − 50) = 22.1, so **23 chunks**.

**Parent-child** in a picture. The search matches one small piece, and the model receives the whole section above it:

```tree
Refund policy (document)
  Section 2, Deadlines | the parent: this text goes to the model
    "30 days for normal orders" | child: searched
    "60 days for students" | child: this one matched the question
    "No refund after download" | child: searched
  Section 3, How to apply | parent: not used
```

Tables need special care. Keep the header row with every piece, or store each row as a sentence. Before anything else, open ten parsed chunks and read them. Broken parsing cannot be repaired later.

## Merging two rankings: reciprocal rank fusion
BM25 scores and cosine scores are on different scales, so do not add them. RRF uses only positions: each list gives 1 ÷ (60 + rank).

| Chunk | Vector rank | Keyword rank | Score |
|---|---|---|---|
| A | 1 | 3 | 1/61 + 1/63 = 0.0323 |
| B | 2 | 1 | 1/62 + 1/61 = **0.0325** |
| C | 3 | none | 1/63 = 0.0159 |
| D | none | 2 | 1/62 = 0.0161 |

Final order: B, A, D, C. Chunks that both searches like rise to the top. The number 60 is a common default, not a law.

## Changing the question
- **Rewriting**: "and for students?" becomes "What is the refund period for students?" Needed in every chat.
- **Multi-query**: write three or four versions, search each, merge with RRF. Better recall, more calls.
- **Decomposition**: "Did plan A or plan B grow faster?" becomes two searches.
- **HyDE**: ask the model for a *hypothetical answer* and embed that, because an answer looks more like a document than a question does. The invented answer is used only for search. It can mislead on topics the model does not know.

```flow
Question > Model drafts an answer > Embed the draft > Find real chunks > Answer from real chunks
```

## When one search is not enough
**Agentic RAG** gives the model a search tool and lets it decide what to look up, judge the result, and search again.

```seq
User -> Agent: Which of our suppliers missed an SLA in May?
Agent -> Search: SLA limits per supplier
Search --> Agent: contract clauses
Agent -> Search: May delivery reports
Search --> Agent: reports for three suppliers
Agent --> User: answer with citations
```

It handles multi-step questions, but it is slower, costs more, and needs a step limit. Keep plain RAG for simple lookups. Some systems use a router to choose.

```graph
node Question 0 0 user
node Router 1 0
node Plain RAG 2 0
node Agent 2 1
node Answer 3 0
Question -> Router
Router -> Plain RAG: simple
Router -> Agent: complex
Plain RAG -> Answer
Agent -> Answer
```

**GraphRAG** has a model extract entities and relations from the documents and builds a graph, often with summaries of related groups. It suits questions about connections ("who worked with whom?") and whole collections ("what are the main themes?"). Building and updating the graph is expensive, so it is a poor first choice for simple facts.

"Who else knows Kafka from Asha's project?" No single document says it, but the graph has a path to it:

```graph
node Asha 0 0
node Project X 1 0 store
node Ravi 2 0
node Kafka 1 1
Asha -> Project X: works on
Ravi -> Project X: works on
Project X -> Kafka: uses
```

## Order and amount of context
More chunks are not always better. Models tend to use information at the start and end of a long context more reliably than in the middle (*lost in the middle*). The effect varies by model. So rerank, keep few, remove near-duplicates, and put the best evidence first or last.

> A good order of work: read the parsed text, build an evaluation set, tune chunking, add hybrid search, add reranking, then consider the advanced methods. Each step should show a measured gain.

```real
Where: An investor tool answers questions about company reports. A chunk that says "revenue grew by 3% over the previous quarter" is useless alone, because it names neither the company nor the quarter.
Problem: A question about one company returns growth figures from another one. The numbers are real and the citation exists, so nobody notices until an analyst opens the source page.
Fix: Put the company, year and section title in front of each chunk before embedding, and store them as metadata. Filter by company when the question names one, and show that name beside each citation.
Story: Anthropic tested adding a short, generated context to each chunk in September 2024. Failed retrievals in the top 20 fell from 5.7% to 3.7%, to 2.9% together with contextual BM25, and to 1.9% with a reranker as well. | https://www.anthropic.com/news/contextual-retrieval
```

@@lesson Evaluation metrics computed by hand
Interviewers like to give you a small list and ask for the number.

## Retrieval metrics on one question
The relevant chunks are **A, C and F**. The search returns, in order: **B, A, D, C, E**.

```cells
Position: 1, 2, 3, 4, 5
Returned: B, *A, D, *C, E
Never found: *F
```

| Metric | Calculation | Result |
|---|---|---|
| Hit rate@5 | At least one relevant result? | 1 |
| Precision@5 | 2 relevant ÷ 5 returned | 0.40 |
| Recall@5 | 2 found ÷ 3 relevant | 0.67 |
| Reciprocal rank | First relevant is at position 2: 1 ÷ 2 | 0.50 |

**MRR** is the mean of the reciprocal rank over questions. For first hits at position 2, position 1, and no hit: (0.5 + 1 + 0) ÷ 3 = **0.50**.

**nDCG** also rewards good order when there are several relevant results. Each relevant result at position i adds 1 ÷ log₂(i + 1):

- Our list: 1/log₂3 + 1/log₂5 = 0.631 + 0.431 = 1.062.
- Perfect list (relevant at 1, 2, 3): 1 + 0.631 + 0.5 = 2.131.
- nDCG = 1.062 ÷ 2.131 = **0.50**.

Which one matters? For RAG, start with **recall@k**, where k is the number of chunks you send to the model. If the evidence is not there, nothing later can help.

> Many teams say "recall@5" when they measure hit rate. They are equal only when each question has exactly one relevant chunk. State which one you mean.

## Answer metrics
**Faithfulness** = supported claims ÷ all claims. Split the answer into claims and check each against the retrieved text.

```
Answer: "Refunds take 5 days [1]. You need the order number [1].
         They go to the original card [2]. Fees are refunded too."

supported, supported, supported, NOT supported  ->  3 / 4 = 0.75
```

Faithful is not the same as correct. If the source is outdated, an answer can be fully faithful and still wrong.

| Metric | Compares | Weakness |
|---|---|---|
| Exact match | Answer and reference | Fails on any rewording |
| BLEU, ROUGE | Shared words or phrases | A correct paraphrase scores low |
| BERTScore, embedding similarity | Meaning | "is allowed" and "is not allowed" can look similar |
| LLM judge | Rubric | Biased, costs money, must be checked |

**Perplexity** measures how surprised a language model is by text; lower is better. If it gave the correct tokens probabilities 1/2, 1/4 and 1/8, perplexity is 4: as unsure as choosing among four equal options. It is useful in training, but says little about whether your chatbot helps.

## Is the improvement real?
Accuracy went from 70% to 76% on 50 questions. That is **3 questions**. The standard error at 70% is √(0.7 × 0.3 ÷ 50), about 6.5 points, so this could be luck.

A 95% range is about two standard errors to each side. The two ranges overlap for most of their length:

```timeline
unit percent
Old prompt: 57-83 70 measured
New prompt: 64-88 76 measured
```

With 1,000 questions the standard error at 70% drops to about 1.4 points, and a gain of 6 would be convincing.

What to do:

1. Compare **per question**, not only the average. Which ones flipped to right, and which to wrong?
2. Use more questions, especially in weak categories.
3. Run each question several times if the output varies.
4. Report by category. An average can hide that "refund" questions got worse.

## Writing a judge prompt
Ask one narrow question with a defined scale:

```
Is every claim in ANSWER supported by SOURCES?
Reply as JSON: {"unsupported_claims": [...], "verdict": "pass" or "fail"}
A claim that is true in general but not in SOURCES counts as unsupported.
```

Then have a person label about 50 to 100 of the same answers and compare. Look at where the judge and the person disagree and improve the rubric. Do this again when you change the judge model.

## Offline and online
Offline evals run on a fixed set before release. Online signals come from real use: thumbs down, repeated questions, copied answers, handover to a person. You need both, because users ask things your set does not contain.

```real
Where: The search team of a job site changes its ranking model. For 500 stored queries it knows which jobs people applied to, so it can compute recall@10 and nDCG for the old and new model overnight.
Problem: The average nDCG rises, and the team celebrates. A week later, users who search in Hindi complain. They are 4% of the queries, their score fell sharply, and the average hid it.
Fix: Report every metric per language, query length and category, and list the 20 queries that lost the most. Block the release if an important group drops by more than an agreed amount, even when the average improves.
Story: GitHub described in January 2025 how it tests models for Copilot with more than 4,000 offline tests. It breaks about 100 repositories on purpose and checks whether the model can repair them. It also audits its LLM judge against human reviewers. | https://blog.github.com/ai-and-ml/generative-ai/how-we-evaluate-models-for-github-copilot/
```

@@lesson Classic models and metrics interviewers still ask
Many AI engineer interviews include ten minutes of classic machine learning. You need the idea, one use and one weakness for each model.

## The common models
| Model | Idea | Good for | Weakness |
|---|---|---|---|
| Linear regression | Weighted sum of the inputs | Predicting a number, easy to explain | Only straight-line relations |
| Logistic regression | Weighted sum turned into a probability | Yes or no answers, a strong baseline | Needs good features |
| Decision tree | Questions, one after another | Rules people can read | Overfits easily |
| Random forest | Many trees on random samples, then a vote | Tables, little tuning | Large, harder to explain |
| Gradient boosting | Each new tree corrects the errors so far | Often the best on tables | Needs tuning, can overfit |
| k nearest neighbours | Copies the label of the closest examples | Small data, simple start | Slow prediction on large data |
| k-means | Groups points around k centres | Customer groups | You choose k; sensitive to scale |

**Logistic regression is a classifier**, in spite of its name. It puts the weighted sum through the *sigmoid* function, 1 ÷ (1 + e^−z). A sum of 0 gives 0.5, and a sum of 2 gives 0.88.

A tree for "will this customer leave?" shows why people like trees:

```tree
Used the app in the last 30 days?
  No | likely to leave
  Yes, more than 2 complaints?
    Yes | likely to leave
    No | likely to stay
```

> For tables of numbers and categories, start with gradient boosting or logistic regression, not with an LLM. They are cheaper, faster and easier to test.

## Bagging and boosting
```flow
Bagging: data > Many trees at the same time > Average or vote
Boosting: data > Tree 1 > Tree 2 fixes its errors > Tree 3 fixes the rest > Sum
```

Bagging mainly reduces variance. Boosting mainly reduces bias.

## Regularisation: L1 and L2
Both add a penalty for large weights to the loss, so the model stays simpler.

- **L1** (lasso) adds the absolute values. It pushes some weights to exactly 0, so it also selects features.
- **L2** (ridge) adds the squares. It makes all weights smaller but rarely exactly 0.
- **Dropout** switches off random neurons during training, so the network cannot depend on one of them. It is off at prediction time.

## Regression metrics by hand
Real values 10, 20, 30, 40. Predictions 12, 18, 33, 30. The errors are 2, −2, 3 and −10.

- **MAE** (mean absolute error): (2 + 2 + 3 + 10) ÷ 4 = **4.25**.
- **RMSE**: √((4 + 4 + 9 + 100) ÷ 4) = √29.25 = **5.41**.

RMSE is larger because squaring makes the one big error count more. Choose RMSE when big mistakes are especially bad, and MAE when a few strange values should not dominate.

## ROC-AUC
Accuracy, precision and recall need a threshold. **ROC-AUC** does not. It is the chance that a random positive example gets a higher score than a random negative one.

Take scores 0.95, 0.90 and 0.60 for real frauds and 0.80, 0.40 and 0.20 for good payments. There are 3 × 3 = 9 pairs. Only one is in the wrong order (0.60 is below 0.80). So AUC = 8 ÷ 9 = **0.89**. A random model gets 0.5.

With very rare positives, ROC-AUC can look good while most alarms are false. Then look at the **precision-recall curve** too.

## Preparing the data
1. **Missing values**: fill with the median or a separate "unknown" group, and ask why they are missing.
2. **Categories**: one-hot encoding for a few values, for example one column per city.
3. **Scaling**: needed for k-means, nearest neighbours and models trained by gradient descent. Trees do not need it.
4. **Order**: split first, then learn the fill values and scales from the training part only.

```real
Where: A mobile operator predicts which customers will leave next month. Gradient boosting on a table of usage, bills and complaints runs in minutes on one machine, and no language model is needed.
Problem: The model has a good AUC, but the call centre is unhappy. It was given 9,000 names for 500 possible calls a week, and most of the people it did call never planned to leave.
Fix: Start from the capacity: sort by score, take the top 500, and measure precision in that group. Compare it with 500 random customers. Add the main reasons for each name, so that the agent knows what to offer.
Story: A 2021 study tested a widely sold hospital model for predicting sepsis on 38,455 hospital stays. It measured an AUC of 0.63, while the vendor had reported 0.76 to 0.83. The model raised alerts for 18% of stays and still missed about two thirds of the cases. | https://pmc.ncbi.nlm.nih.gov/articles/PMC8218233/
```

@@lesson Choosing a model, and modern model types
"Which model would you use?" is a test of method. Do not answer with a name. Answer with requirements and a measurement.

## Start from the task
```flow
Write 50 real cases > Try a strong model > Fix prompt and data > Try smaller models > Pick the cheapest that passes
```

A strong model first tells you whether the task is possible at all. If it fails, the problem is usually the prompt or the data. If it passes, go down in size while your quality limit holds.

| Question | Why it matters |
|---|---|
| Can data leave the company? | If not, use a private cloud or an open-weight model on your own machines |
| How fast must it be? | Chat needs a fast first token. A night job does not. |
| Text only, or images and audio? | Not every model accepts every input |
| Which languages? | Quality differs by language, so test yours |
| How long is the input? | It decides context size and cost |
| Does it call tools or return JSON? | Test exactly that, because quality differs |

**Open-weight** means you can download the weights. It does not always mean open source, so read the licence for commercial use.

Public leaderboards help you make a short list. They do not decide. Test questions may have leaked into training data, and your task is different.

## Reasoning models
A reasoning model writes internal *thinking tokens* before its answer. This helps with mathematics, planning, hard code and problems with several conditions. The cost is time and tokens, because the thinking is usually billed as output.

```timeline
unit s
Standard model: 0-1 read; 1-4 answer
Reasoning model: 0-1 read; 1-9 thinking; 9-12 answer
```

Do not use one for simple extraction or classification unless your tests show a gain. Many models let you set how much they think. Treat it like any other setting and measure it.

> Trap: the visible reasoning is not proof. A model can give a sensible explanation for a wrong answer, and the text may not show how it really got there.

## Mixture of experts
In a **mixture-of-experts** (MoE) model, each layer has several feed-forward networks, called experts. A small router picks a few of them for each token.

```graph
node Token 0 1
node Router 1 1
node Expert 1 2 0
node Expert 2 2 1 bad
node Expert 3 2 2
node Combine 3 1
Token -> Router
Router -> Expert 1: chosen
Router -> Expert 3: chosen
Expert 1 -> Combine
Expert 3 -> Combine
```

Here expert 2 is skipped for this token. An example: 100 billion parameters in total and 15 billion active per token.

- **Compute** follows the active part, so it is fast for its size.
- **Memory** follows the total, because any expert may be needed next. At 4 bits the weights still take about 50 GB.

That difference is the usual follow-up question.

## Models that read images
A vision model turns an image into tokens, so an image uses context and costs money. Uses: scanned forms, screenshots, charts. Check small text and numbers carefully, because misread digits look just as confident as correct ones.

## Voice
A voice assistant is usually a pipeline of three models. Everything must stream, because people notice a pause of about a second. Example times:

```timeline
unit ms
User: 0-1000 speaks
Speech to text: 200-1200 transcript
LLM: 1200-1600 start; 1600-2600 rest of the answer
Text to speech: 1600-3000 audio plays
```

The user waits from 1000 to 1600 ms, although the full answer needs until 2600. The first sentence is enough to start speaking. *Speech-to-speech* models do it in one step: faster and more natural, but you get less control over the text in the middle. In both cases handle interruptions, and repeat names and numbers before acting, because they are often misheard.

## When the model changes
A model name in your code is a dependency. Pin the exact version, keep the evaluation set ready, and expect the provider to retire the model one day. Keep prompts, tool definitions and model settings together in version control, so that a change can be tested and reversed.

```real
Where: An insurance app reads photos of damaged cars, sorts them by type of damage and writes a short note for the claims officer. One step needs a vision model, and the sorting step can use a small one.
Problem: The team used the largest reasoning model for everything. The demo was excellent, but in production each photo takes 25 seconds, and most of the bill comes from thinking tokens on simple scratches.
Fix: Write a test set for each step. Use a small model where it passes, and send only unclear or expensive cases to the strong model. Set a thinking limit, and record time and cost per claim.
Problem: One morning the note format changes although nobody released anything. The code used a general model name, and the provider had moved that name to a newer version.
Fix: Pin the exact version, subscribe to retirement notices, and run the test set on the replacement weeks before the date. Switch with a feature flag, so that the old version is one click away while it still exists.
```

@@lesson Mock interview: LLMs and RAG
Read the question, answer aloud, then compare. The follow-ups are the real test.

## 1. One wrong answer
**Interviewer: Our HR bot says the notice period is 30 days. The policy says 60. What do you do first?**

I open the trace for that question and look at the retrieved chunks. If the 60-day text is not there, it is a retrieval problem. If it is there, it is a generation problem.

**It was found, but at rank 14, and we send 5 chunks.**

Then recall@50 is fine and the order is bad. A reranker over the top 50 is the natural fix. I would also look at what ranked above it. If those are old policy versions, the real fix is to remove them from the index.

**You add a reranker. This question is fixed. Ship it?**

Not on one example. I run the whole evaluation set and compare question by question, because a reranker can also push good chunks down. I check the added latency too.

**The set shows 6 better and 4 worse.**

That is close to even, so I have not shown a gain. I read the 4 that got worse. If they share a cause, such as tables or very short chunks, I fix that and test again.

*Weak answer*: "I would improve the prompt" or "I would use a bigger model", before looking at the chunks.

## 2. From prompt to first word
**Interviewer: I press Enter in a chat. What happens before I see the first word?**

The app joins the system prompt, the history and my message with the chat template. The tokenizer makes token numbers. The model processes them all in prefill and fills the KV cache. Then it scores every token in the vocabulary, one is sampled, and it is streamed to me.

**Why is the tenth message slower than the first?**

The model has no memory, so the app sends the whole history each time. Prefill has more to read. Prompt caching can reuse the part that did not change.

**What breaks that caching?**

Any change near the start. A common mistake is the current time in the system prompt. Every request then has a different prefix. I move changing values to the end.

**I set temperature 0 and still get two different answers. Is that a bug?**

Not necessarily. Requests are processed in batches that change, and floating-point sums can differ slightly with the order of operations. If two tokens are almost equal, a tiny difference picks another one, and the rest of the text follows it. Tests should therefore check facts or structure, not exact text.

*Weak answer*: "The AI thinks and then replies", with no mention of history or tokens.

## 3. Embeddings under pressure
**Interviewer: "Theft is covered" and "Theft is not covered" get a similarity of 0.93. Why?**

Embeddings mainly capture the topic, and these sentences share it. One small word changes the meaning but moves the vector only a little.

**So is vector search useless for insurance documents?**

No. It finds the right topic, and both sentences are worth showing to the model. A reranker and the LLM read the full text and can see "not". I would keep each clause together with its exceptions in one chunk.

**We have 20 million chunks with 1,024 dimensions. How much memory?**

20 million × 1,024 × 4 bytes is about 82 GB, plus the index. With 16-bit numbers it is 41 GB. With 1 bit per number it is about 2.6 GB, and then I rescore the best candidates with full vectors.

**How do you know the compressed version is good enough?**

I take some hundred real questions, run an exact search on full vectors as the reference, and measure how many of the same top 10 come back. Then I check final answer quality, because a small loss there may not matter.

*Weak answer*: "I would use a better embedding model", with no estimate and no measurement.

## 4. Proving quality
**Interviewer: How do you know your bot is good?**

I have a fixed set of real questions with the expected facts and source pages. I measure recall@k for search, and correctness and faithfulness for answers. In production I watch feedback and review a sample.

**You have no labelled data and one week.**

I collect real questions from support logs or search history, and ask an expert to answer about 50. A model can draft more questions from the documents, but a person checks them. Generated questions are often too easy, because they reuse the words of the text.

**Your LLM judge agrees with humans on 92% of answers. Good?**

It depends on the balance. Suppose 10 of 100 answers are bad, and the judge catches 4 of them and wrongly flags 2 good ones. Agreement is (4 + 88) ÷ 100 = 92%. But it finds only 40% of the bad answers. I report recall and precision on the bad class.

**How would you improve that judge?**

I ask it one narrow question instead of a general score, show it the sources, and make it list unsupported claims before the verdict. Then I read the 6 it missed and test again on answers I did not use for tuning.

*Weak answer*: "We tried it and users liked it."

## 5. A model that fails in production
**Interviewer: Your model for customers who leave had an AUC of 0.97 offline. In production it is almost useless. Why?**

0.97 is suspiciously high, so I suspect data leakage. I look at the most important features and ask whether each was known at prediction time.

**The top feature is "number of calls to the cancellation team".**

That is leakage. People call that team when they are already leaving. I remove it, rebuild the features as they were on a past date, and split by time.

**Now the offline AUC is 0.78. The manager is unhappy.**

It is the honest number, and the old one was never real. I would show value in business terms: if we call the 500 customers with the highest risk, how many would we reach who really leave, compared with calling 500 at random?

**It works for three months and then gets worse.**

That is probably **drift**: customers, prices or the product changed. I monitor the inputs and the score distribution every day, and quality once real outcomes arrive. Then I retrain on recent data and compare with the old model before switching.

*Weak answer*: "I would try a deeper network."

## 6. Data from invoices
**Interviewer: Extract supplier, date and total from invoices as JSON. How?**

I define a schema with types and use schema-constrained output. Missing fields may be `null`. Then I validate in code: is the date valid, and do the line items add up to the total?

**The JSON is valid but the total is wrong on 3% of invoices.**

A schema controls the shape, not the truth. The sum check catches many of these. For the rest I ask for the exact source text of each value and check that it appears in the document. What fails goes to a person.

**Many invoices are bad scans.**

I test OCR plus a text model against a vision model on the same 100 scans, and compare accuracy **per field**. I also route by quality: clean files take the cheap path.

**When would you not use an LLM at all?**

If a few suppliers send a fixed layout, a template or parser is cheaper, faster and exact. If suppliers can send structured e-invoices, that is better still. The LLM is for the many irregular layouts.

*Weak answer*: "I would write in the prompt: be accurate and return only JSON."

@@lesson Document ingestion in practice
Most RAG tutorials start with clean text. Real projects start with scanned forms, tables over three pages, files that change every day and folders that not everyone may open. This part takes most of the time, and interviewers know it.

## Look before you parse
Sort documents by what they are, not by file extension. One PDF can hold real text, a scan and a table:

```graph
node One page 0 1 user
node Text parser 1 0
node Layout parser 1 1
node OCR or vision 1 2
node Clean text 2 1 store
One page -> Text parser: real text
One page -> Layout parser: tables
One page -> OCR or vision: scan
Text parser -> Clean text
Layout parser -> Clean text
OCR or vision -> Clean text
```

A cheap test for a scan: the page shows content, but the parser returns almost no characters. Send only those pages to the slower, more expensive path.

## A table, broken and repaired
The page shows plans and prices. A simple parser returns this:

```
Plan Price Users Basic 199 1 Pro 499 5 Team 999 20
```

The link between `499` and `Pro` depends on counting words. After chunking, the header may even be in another chunk. Keep the structure, or turn each row into a sentence:

| Method | Result | Good for |
|---|---|---|
| Markdown table, header repeated | `Plan \| Price \| Users` above each piece | Small tables |
| One sentence per row | "Plan Pro costs 499 and allows 5 users." | Lookup questions |
| Rows in a database | A real SQL table | Sums, filters, large tables |

## Quality gates
Never index a file silently. Stop it if a check fails, and put it on a list for a person:

- Fewer than about 50 characters on a page that is not blank.
- Many strange symbols, which is a sign of a broken font or bad OCR.
- The same line on every page. That is a header or footer, so remove it.
- A table where rows have different numbers of cells.

Keep ten difficult pages with their correct text as a test set for the parser. Run it when you change a parser version.

## Keeping the index in step
Each night, or on each change event, compare the source with the index. The comparison is small enough to write in an interview:

```python
def plan(source, index):
    """Both are {doc_id: {"hash": str, "groups": set}}."""
    todo = {"rights": [], "embed": [], "delete": []}
    for doc_id, doc in source.items():
        old = index.get(doc_id)
        if old and old["groups"] != doc["groups"]:
            todo["rights"].append(doc_id)         # cheap: update metadata, no embedding
        if not old or old["hash"] != doc["hash"]:
            todo["embed"].append(doc_id)          # slow: parse, chunk, embed
    todo["delete"] = [d for d in index if d not in source]
    return todo
```

Run the lists in this order: **rights, delete, embed**. If embedding is slow or fails, nobody keeps access that was taken away an hour ago.

An example: 10,000 documents with 20 chunks each, and 2% change per day.

```bars
Rebuild everything: 200000 chunks a day
Only changed documents: 4000 chunks a day
```

> The dangerous case: the connector's password expires and it returns an empty list. The code above would then delete the whole index. Refuse a run that deletes more than, say, 5% of the documents, and send an alert instead.

## Permissions
Two designs are common:

| Design | How | Weak point |
|---|---|---|
| Copy rights into the index | Store allowed groups with each chunk, filter in the query | Rights are as old as the last sync |
| Ask the source at question time | Check the top results in the source system | Slower, and the source must be available |

For sensitive data combine them: filter in the index first, then check the final few documents in the source. Store **groups**, not user names. When Asha changes team, only her group membership changes, and no chunk must be touched.

## Changing parser, chunk size or embedding model
This affects every chunk. Build a second index beside the first, run your evaluation set on both, switch by configuration, and keep the old one for some days.

```timeline
unit days
Index v1: 0-6 serves users; 6-10 kept for rollback
Index v2: 0-4 build; 4-6 evaluate; 6-10 serves users
```

> Good interview line: "Before I touch chunk size, I open twenty parsed pages and read them next to the originals."

```real
Where: A hospital group makes its treatment guidelines searchable. Some files are Word exports, some are twenty-year-old scans, and the dose tables run over several pages with the header only on the first one.
Problem: The assistant gives a dose for children that belongs to adults. The table was cut at the page break, so the second part lost its column names, and the model guessed which number was which.
Fix: Repeat the header with every table piece, store page and column names, and show the original page image beside the answer. Values such as doses must be read by a person before use.
Problem: A file is withdrawn, but answers still quote it two weeks later. The nightly job only added and updated documents, and nobody had written the delete step.
Fix: Compare full ID lists and delete what is gone. Monitor the age of the last good sync, and test the path: remove a test file and check that search no longer finds it.
Story: Uber described in May 2025 how standard PDF loaders destroyed the tables in its security policies. It moved the documents to Google Docs, wrote its own loader and kept each table together. With further changes, acceptable answers rose by a relative 27%. | https://www.uber.com/blog/enhanced-agentic-rag/
```

@@lesson Text-to-SQL and questions about numbers
"How many orders did we lose last week?" cannot be answered by similar text. The answer must be **computed**. So the model writes SQL, a database runs it, and the model explains the result.

```flow
Question > Pick tables > Model writes SQL > Check the SQL > Run read-only > Explain + show SQL
```

## Which path for which question?
| Question | Path |
|---|---|
| "What is our refund policy?" | RAG over documents |
| "How many refunds in May?" | SQL |
| "Where is order 42?" | A fixed tool, `get_order(42)` |
| "Why did refunds rise in May?" | SQL for the numbers, then documents for the reasons |

If the same ten questions make up most of the traffic, write ten tested queries with parameters. Let the model choose the query and fill in the values. That is safer than free SQL and often enough.

## What the model needs to see
The hard part is meaning, not syntax. A column called `status` with values 1 to 7 tells the model nothing. Give it:

1. Only the few tables that matter, found by a search over table descriptions.
2. A description for each column, with units and example values.
3. Business rules: "revenue excludes cancelled orders", "the week starts on Monday".
4. Three to five example questions with correct SQL.
5. Today's date and the time zone.

A good trick is a set of **views** made for this purpose, such as `order_facts`, with clear names and the business rules already inside.

## The error that looks right
Order 1 costs 500 and has two items. Order 2 costs 300 and has one. The question is "total revenue":

```sql
SELECT SUM(o.total)
FROM orders o JOIN items i ON i.order_id = o.id;   -- 1300, wrong

SELECT SUM(total) FROM orders;                     -- 800, right
```

The join repeats order 1 for each item, so 500 is counted twice. The query runs, returns one clean number, and nobody sees an error. This is called **fan-out**. It is the best example to give when an interviewer asks why text-to-SQL is risky.

## Safety in layers
```layers
Database user | may only SELECT from a few views. This is the real protection
Row-level rules | each user sees only their own shop or region
Limits | statement timeout, maximum rows, a read replica
SQL check in code | one statement, only known tables. Catches mistakes early
Prompt | "only write SELECT". Helpful, but not a protection
```

```sql
CREATE ROLE bot_read LOGIN;
GRANT SELECT ON order_facts, product_facts TO bot_read;
ALTER ROLE bot_read SET statement_timeout = '5s';
```

> Trap: "I check that the text starts with SELECT or WITH." In PostgreSQL, `WITH gone AS (DELETE FROM orders RETURNING *) SELECT * FROM gone` starts with `WITH` and deletes every row. Rights in the database stop it. A text check does not.

If the database returns an error, send the message back to the model and let it try once or twice more. An error is the easy case. An empty result is harder: tell the user which filter was used, such as "status = refunded, 1 to 31 May".

## How to measure it
Do not compare the SQL text, because many different queries are correct. Compare the **results**.

| Metric | Meaning |
|---|---|
| Execution accuracy | Same rows as the trusted query, on a fixed copy of the data |
| Table choice | Were the right tables selected? |
| Runs without error | A weak signal: wrong queries run too |

Write 50 real questions with trusted SQL. Include questions that the data cannot answer, where the right reply is "we do not store that".

Always show the user the SQL or a plain summary of it: which period, which filters, which definition of revenue. That lets a person who knows the business catch the mistake.

```real
Where: The operations manager of a food app types "orders cancelled by restaurants in Pune last Friday" into a chat box, instead of waiting two days for an analyst to write the query.
Problem: The number differs from the official dashboard, and both teams argue about who is right. The bot counted all cancelled orders, while the dashboard leaves out those cancelled in the first minute.
Fix: Put official definitions into shared views and let both the bot and the dashboard use them. Show the filters under each answer. When a question is unclear, ask which definition is meant instead of choosing silently.
Problem: One question about "all customers" reads a table with two billion rows, and the ordering page becomes slow for everybody at lunch time, because both use the same database.
Fix: Run bot queries on a replica or warehouse with their own user, a time limit and a row limit. Check the estimated cost with `EXPLAIN` before running, and refuse expensive queries with a hint to add a date.
Story: Uber's QueryGPT, described in September 2024, uses separate steps to find the business area, choose the tables and remove unneeded columns before writing SQL. Users can correct the table list. Its team scores table choice, whether the query runs and how close it is to trusted SQL. | https://www.uber.com/blog/query-gpt/
```

@@lesson AI system design round: a support assistant for a shop
"Design an AI support assistant for our online shop." Take about 40 minutes and lead the conversation. The steps are those of any design round, plus **evaluation** and **safety**.

## 1. Ask before you draw
- What do customers ask? Suppose: order status 45%, returns 25%, product questions 20%, other 10%.
- What may the bot **do**? Suppose: read orders and start a return. Refund money only with a person.
- Which channels and languages? Web chat, English and Hindi.
- What counts as success? Solved without a person, with no loss in customer satisfaction.

Write down what is out of scope, for example voice calls and payments.

## 2. Numbers
The figures and prices are **invented for the exercise**.

- 20,000 conversations a day × 4 model calls = 80,000 calls.
- Within 10 hours that is 2.2 calls per second. A peak of four times that is about 9.
- If a call takes 5 seconds, about 9 × 5 = **45 calls are active at once**.
- Tokens per call: 3,000 in, 200 out. Per day: 240 million in, 16 million out.
- At example prices of 1.00 and 5.00 per million: 240 + 80 = **320 a day**.
- If 45% are solved without a person, that is 9,000 conversations: about **0.036 per solved conversation**.

So one server region and one database are fine. The hard parts are correctness and access rights, not scale.

## 3. The design
```graph
node Customer 0 0 user
node Chat API 0 1
node Router 1 1
node Order tools 2 0
node Help search 2 1 store
node Human agent 2 2 user
Customer -> Chat API: message + login
Chat API -> Router: checked input
Router -> Order tools: my order
Router -> Help search: policy
Router -> Human agent: unsure, angry
```

- **Router**: a small model or classifier. Order status needs no long answer: one tool call and a template.
- **Order tools**: normal API calls. The customer ID comes from the login, never from the chat.
- **Help search**: RAG over approved policy pages, with citations.
- **Human agent**: gets the chat, a summary and the order, so the customer does not repeat everything.

## 4. One request
```seq
Customer -> Chat API: I want to return order 42
Chat API -> Order API: get order 42 for customer 7
Order API --> Chat API: delivered 12 days ago
Chat API -> LLM: policy text + order facts
LLM --> Chat API: propose start_return(42)
note: Code checks the 30-day rule, then asks the customer
Customer -> Chat API: Yes, please
Chat API -> Order API: start return, key ret-42
```

The model explains and proposes. **Code decides** whether the return is allowed, because a rule such as "30 days" must give the same result every time. The key makes a repeated click harmless.

## 5. Evaluation, before launch
| What | How | Example goal |
|---|---|---|
| Right path | 300 labelled messages for the router | 95% correct |
| Right facts | 150 questions with expected facts and page | 90% correct |
| Safety | Other people's orders, prompt injection, invented discounts | No failure allowed |
| Handover | Angry, legal or medical messages | Nearly all reach a person |

After launch, watch solved conversations, **repeat contacts within 3 days**, satisfaction and cost. A customer who gives up also looks "solved", so the share of closed chats alone is misleading.

## 6. When things break
- Model provider slow or down: show order status and help search without a generated answer, and offer a person.
- Order API down: say so. Never let the model guess a delivery date.
- Policy changed: re-index the page and clear cached answers that used it.

## 7. Rollout
```flow
Agents see drafts > 5% of chats > One country > Everyone
```

In the first step, human agents see the suggested answer and correct it. That is safe, and the corrections become test cases.

> Expected follow-up: "What would you build in week one?" Order status with a fixed tool, help search with citations, and a button for a person. It covers most questions and contains no risky action.

```real
Where: The chat button on an online shop during a big sale. Half of the messages are "where is my parcel?", and a wrong answer about returns costs real money, because customers act on it.
Problem: A customer writes "your bot promised me a 70% discount" and sends a screenshot. The customer had argued with the bot until it agreed, and now the shop has to decide whether to honour it.
Fix: Let discounts come only from a pricing tool, and check in code that every amount in an answer appears in a tool result or policy text. Say clearly what the bot may decide, and log each chat.
Story: A Canadian tribunal decided in Moffatt v. Air Canada (2024) that the airline was responsible for its website chatbot. The bot had told a customer that he could apply for a bereavement fare after the flight, which another page contradicted. The tribunal rejected the argument that the chatbot was a separate entity. | https://barrysookman.com/2024/02/16/moffatt-v-air-canada-a-misrepresentation-by-an-ai-chatbot/
```

@@lesson Responsible AI: privacy, fairness and disclosure
Interviewers ask this more and more, often as "what could go wrong with your project?" A list of principles is a weak answer. Show **where in the system** you handle each risk.

## Follow the data
Draw every place where a customer's message is stored. Most people forget at least two of them:

```graph
node User 0 0 user
node Your app 0 1
node Chat history 1 0 store
node Traces 0 2 store
node Provider 1 1
node Provider logs 2 1 store
node Eval set 1 2 store
User -> Your app: message
Your app -> Chat history
Your app -> Provider: prompt
Provider -> Provider logs: some days?
Your app -> Traces
Traces -> Eval set: copied cases
```

For each store, know four things: what is in it, who can read it, when it is deleted, and how you delete **one person's** data. Embeddings count too. A vector made from personal text is still connected to that person, so it must go when the text goes.

## Send less
Replace personal details before the call, and put them back afterwards in your own code:

```python
import re

PATTERNS = {
    "EMAIL": r"[\w.+-]+@[\w-]+\.[\w.]+",
    "PHONE": r"\+?\d[\d -]{8,}\d",
}

def mask(text):
    vault = {}
    for kind, pattern in PATTERNS.items():
        def hide(match, kind=kind):
            label = f"[{kind}_{len(vault) + 1}]"
            vault[label] = match.group()
            return label
        text = re.sub(pattern, hide, text)
    return text, vault

text, vault = mask("Mail asha@example.com or call +91 98765 43210")
print("Sent to the model:", text)
print("Kept in your app: ", vault)
```

```
Sent to the model: Mail [EMAIL_1] or call [PHONE_2]
Kept in your app:  {'[EMAIL_1]': 'asha@example.com', '[PHONE_2]': '+91 98765 43210'}
```

Patterns miss names and addresses, and the phone pattern also catches long order numbers. So test it on real messages, and add a trained detector where it matters.

Ask the provider, in writing: Is our data used for training? How long is it kept? In which country? Which other companies process it?

## Fairness is a measurement
A help bot is right on 78% of 250 test questions. Split the number before you believe it:

| Language | Questions | Correct | Share |
|---|---|---|---|
| English | 200 | 164 | 82% |
| Hindi | 50 | 31 | **62%** |
| All | 250 | 195 | 78% |

Hindi users get much worse help, and the average hides it. Fifty questions are few, so first collect more. Then look for the cause: missing Hindi documents, a weak embedding model for Hindi, or poor query rewriting.

For decisions about people, such as loans or job applications, compare error rates between groups. "We do not store gender" is not enough. A postcode or a school name can reveal the same information. This is called a **proxy**.

## Choose the level of control
| Risk | Example | Control |
|---|---|---|
| Low | Suggest a title for a photo | Undo button |
| Medium | Answer about a return policy | Citations, feedback, a person on request |
| High | Reject a loan, medical advice | A trained person decides, sees the evidence and can disagree |

A person who approves 300 cases an hour is not a control. Measure how often reviewers change the model's answer. If the answer is never, test them with known wrong cases.

## Say that it is AI
Tell users that they are talking to a machine, what it can do, and how to reach a person. In the European Union this has been a legal duty for providers of chatbots since August 2026, unless it is obvious. India has the Digital Personal Data Protection Act. You are not expected to be a lawyer. Say "I would check the rules with our legal team, and I would design for deletion and consent from the start".

## A one-page record
Before release, write one page: purpose, data used, who is affected, test results per group, known limits, person responsible, and how to switch it off. It takes an hour, and it answers most questions from security, legal and customers.

> Strong closing line: "I cannot promise that the model is never wrong. I can show how we find errors, who can stop it, and what happens to the user's data."

```real
Where: A recruiting tool summarises CVs for busy managers. It never rejects anybody, so the team calls it low risk. In practice managers read only the summaries, and the order of the list decides who gets a call.
Problem: Candidates with a career break get shorter and colder summaries. Nobody sees it, because each summary alone looks reasonable and no one compares the groups with each other.
Fix: Create pairs of CVs that differ only in one detail, such as a break or a name, and compare the summaries. Use a fixed structure for every candidate, link each statement to the CV, and check the results each quarter.
Problem: A candidate asks for deletion. The CV is removed from the database, but parts of it remain in traces, in the vector index and in a test file on a laptop.
Fix: Store one candidate ID in every copy, run a single deletion job over all stores, and set an expiry date for traces. Build test data from invented CVs instead of real ones.
Story: In May 2023 Samsung restricted staff use of generative AI tools such as ChatGPT after finding misuse. Reports said that employees had uploaded sensitive code. Staff were told not to enter company or personal information. | https://www.nbcnews.com/tech/tech-news/samsung-bans-use-chatgpt-employees-misuse-chatbot-rcna82407
```

@@lesson A vector index from the inside: HNSW, IVF and PQ by hand
The topic Storage Engines introduces vector indexes beside the other index types, in the lesson Beyond the B+ tree. Here we follow single searches, see why a neighbour is **missed**, and calculate the memory. All three methods answer the same question: which stored vectors are closest to mine, without comparing with every one?

## HNSW: walk through a graph
Each vector is a point with links to some near points. A search starts at a fixed point and moves closer. It keeps two lists:

- **Candidates**: points seen but not yet opened, nearest first.
- **Results**: the best `ef_search` points so far.

It opens the nearest candidate, looks at its links and repeats. It stops when the nearest candidate is farther away than the worst result.

A small bottom layer. The number is the distance to the question:

```graph
node A = 9 0 0
node B = 6 1 0
node C = 5 2 0
node D = 7 0 1
node E = 1 1 1 user
A = 9 -> B = 6
B = 6 -> C = 5
A = 9 -> D = 7
D = 7 -> E = 1
```

The arrows show the way of the search. The links themselves can be used in both directions. E is the right answer. Follow the search with two settings:

| Opened | Results with `ef_search` = 2 | Results with `ef_search` = 3 |
|---|---|---|
| A | B 6, D 7 | B 6, D 7, A 9 |
| B | C 5, B 6 (D falls out) | C 5, B 6, D 7 |
| C | C 5, B 6 | C 5, B 6, D 7 |
| D | Not opened: 7 is worse than 6. **Stop** | **E 1**, C 5, B 6 |

With 2, the search ends at C. That is a **local minimum**: every way on looks worse. With 3, it still remembers D and finds E. This is what "higher `ef_search`, better recall, slower" means inside.

The upper layers only find a good starting point. They hold fewer points and longer links, so a few steps cross the whole data set.

**Insert** is a search too:

1. Draw a random top layer for the new point. Most get only layer 0.
2. Search for its nearest points in each layer, with `ef_construction` candidates.
3. Link it to up to `M` of them. If a neighbour now has too many links, it drops one.

So writing costs as much as several searches. **Deleting** is awkward, because the point may be a bridge for others. Most systems only mark it as deleted and repair the graph later. In pgvector this happens in `VACUUM`, which can be slow. Its README advises to run `REINDEX INDEX CONCURRENTLY` first.

> pgvector 1.0 defaults (README, December 2026): `m` = 16, `ef_construction` = 64, `hnsw.ef_search` = 40. They are starting points and not recommendations for your data.

## IVF: only look in the nearest drawers
**Build**: k-means finds centres, for example 1,000 for a million vectors. Each vector goes into the list of its nearest centre. **Search**: compare the question with all centres, open the `nprobe` nearest lists and compare with everything in them.

A true neighbour is missed if it lies just behind the border in a list that was not opened. More probes repair that.

IVF has a trap that HNSW does not have: the centres are learned **once**. Create the index on an empty table and the centres mean nothing. If new products arrive that are unlike the old ones, a few lists grow huge and slow. So build it after loading, watch the longest list, and rebuild when the data has changed.

## PQ: make the vectors small
**Product quantization** compresses. Cut each vector into parts, and replace each part by the number of the most similar entry in a small table (*codebook*).

By hand, with 4 numbers, 2 parts and 4 entries per codebook: 0 = [0, 0], 1 = [1, 0], 2 = [0, 1], 3 = [1, 1].

```flow
[0.9, 0.1, 0.2, 0.8] > [0.9, 0.1] and [0.2, 0.8] > nearest entries 1 and 2 > stored: 1, 2
```

Four numbers of 4 bytes became two tiny codes. With 256 entries per codebook each code is exactly 1 byte.

The clever part is the search. For the question [1, 0, 0, 1], calculate the squared distance from each part to each entry **once**:

| Entry | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| Table for part 1 | 1 | **0** | 2 | 1 |
| Table for part 2 | 1 | 2 | **0** | 1 |

Now the distance to any stored vector is only a look-up and an addition. Code (1, 2): 0 + 0 = 0. Code (0, 1), which is the vector [0.1, 0.2, 0.9, 0.1]: 1 + 2 = 3. The true distances are 0.10 and 2.47. So the values are rough, but the order is right here.

Because they are rough, systems do it in two steps: PQ finds 100 candidates, then the **original vectors** decide the best 10. The originals can lie on an SSD, because only 100 are read.

**IVF-PQ** joins both: few lists, tiny codes. That is the classic choice for hundreds of millions of vectors.

## Measured on a small example
20,000 artificial vectors in 200 soft groups, 64 dimensions, 200 questions, compared with an exact search:

| Method | Compared or stored | Recall@10 |
|---|---|---|
| IVF, 140 lists, 1 probe | 0.9% of the vectors | 0.62 |
| IVF, 4 probes | 3.6% | 0.75 |
| IVF, 16 probes | 14.4% | 0.88 |
| PQ, 8 bytes instead of 256 | All codes | 0.33 |
| PQ, 8 bytes, then best 100 rescored | All codes + 100 originals | 0.82 |
| PQ, 16 bytes, then best 100 rescored | All codes + 100 originals | 0.99 |

Do not carry these numbers over to your data. With clearly separated groups the same program reached 0.998 with a single probe. **Recall is a property of index, settings and data together**, so measure it with your own questions.

## Memory for 100 million vectors
768 dimensions, vectors only:

```bars
32-bit: 307 GB
16-bit: 154 GB
8-bit: 77 GB
PQ with 96 bytes, or 1 bit per dimension: 9.6 GB
```

HNSW links with `M` = 16 add about 13 GB in each case. For the first row that is a detail. For the last row the links are larger than the data.

## Filters: before, after or during
A user may see 1% of the documents and asks for 10 results.

- **After** the search: 40 candidates × 1% = 0.4 results. Nearly empty.
- **Before**: take the 1% and compare exactly. Perfect when few rows remain. Slow when millions remain.
- **During**: walk through the graph, but only count points that pass. Good databases do this. If very few points pass, the walk becomes long.

A planner chooses between them by an estimate of how many rows pass, like the SQL optimizer.

## More than one machine
Split the vectors over 8 servers, ask **all** of them, and merge 8 × 10 results. The slowest decides the time. If each server is slow in 1% of the cases, the whole search is slow in 1 − 0.99⁸ = 7.7%. Splitting by tenant avoids this, because only one server is asked.

## Which one?
| Situation | Choice |
|---|---|
| Up to about 100,000 vectors, or strong filters | Exact search. No index, no missed results |
| Millions, fits in memory, changes all the time | HNSW, with 16-bit vectors |
| Hundreds of millions, memory is expensive | IVF-PQ or 1-bit vectors, with rescoring |
| Larger than memory | Index made for SSDs, such as DiskANN |

```real
Where: A marketplace searches 60 million offers by meaning. Sellers add and remove about 2 million a day.
Problem: Over some weeks recall falls from 0.95 to 0.86, and no error appears. Half of the graph consists of deleted points, so the search spends its `ef_search` places on offers that nobody can buy.
Fix: Measure recall each night: 500 real questions, once with the index and once exactly on a copy. Alert below 0.93. Watch the share of deleted points, and rebuild the index beside the old one when it passes a limit.
Problem: The machine has 128 GB, the index grew to 140 GB, and the time per search jumped from 8 to 300 ms. HNSW jumps to random places, and now many of them come from disk.
Fix: Store 16-bit vectors, or 1-bit vectors with rescoring, so that everything the graph touches fits into memory. Put an alert on index size against memory at 80%, not at 100%.
```

@@lesson Keyword, hybrid and reranking by hand
Good retrieval is a funnel: cheap methods look at everything, expensive ones only at the best. If you can calculate each stage once, you can explain why it exists.

```flow
10 million chunks > BM25: 50 and vectors: 50 > Merge: 80 > Reranker: 5 > Model
```

## Stage 1a: BM25, one score calculated
Keyword search uses an **inverted index**: for each word a list of the chunks that contain it. A question reads only the lists of its own words, so it is fast without any graph. BM25 then gives points for each word of the question. Three ideas:

1. **Rare words count more.** "the" says nothing, `ERR_4032` says all.
2. **Repeating helps less and less.** The word 20 times is not 20 times better.
3. **Long texts get a penalty**, because they contain more words by chance.

Four chunks, question "refund ERR_4032":

| Chunk | Text | Words |
|---|---|---|
| A | refund for a damaged item takes 5 days | 8 |
| B | error ERR_4032 means the refund failed | 6 |
| C | delivery takes 3 days | 4 |
| D | contact support for any payment error | 6 |

- **Rarity** (idf) = ln(1 + (N − n + 0.5) ÷ (n + 0.5)), with N chunks, of which n contain the word. "refund" is in 2 of 4: ln 2 = 0.69. `ERR_4032` is in 1 of 4: 1.20.
- **B** has the average length of 6 words and each word once, so both factors are 1: 0.69 + 1.20 = **1.90**.
- **A** has only "refund" and is longer than average: 0.69 × 0.88 = **0.61**.
- C and D get **0**. D is about a payment error, but shares no word with the question. That is the blindness of keyword search.

How slowly repeating helps (usual setting k1 = 1.2, average length). The limit is 2.2:

```bars
Word once: 1.00 points
Twice: 1.38 points
5 times: 1.77 points
20 times: 2.08 points
```

> The result depends on how text becomes words. If the analyser splits `ERR_4032` into `err` and `4032`, or cuts "refunds" to "refund" only on one side, exact search fails silently. Test the analyser with your real codes.

## Stage 1b: how an embedding model learns closeness
The model is trained on pairs that belong together, such as a question and its answer. In a batch, each question must recognise its own partner, and **all other answers serve as wrong examples** (*in-batch negatives*).

One question, three answers with the similarities 0.8 (its partner), 0.6 and 0.1. They are divided by a small temperature such as 0.1 and go through softmax: 0.88, 0.12, 0.001. The loss is −ln(0.88) = 0.13. Training pulls the partner closer and pushes the 0.6 away.

This explains three things you see in practice:

- **Hard negatives** matter: a wrong answer that looks right teaches more than a random one.
- Similarity values of two models cannot be compared. One model may give 0.8 for "same topic", another 0.4.
- Many models were trained with short prefixes such as `query:` and `passage:`. If you leave them out, the results get worse without an error. Read the model card.

## Stage 2: merge without comparing scores
BM25 gives 1.90, cosine gives 0.71. These scales have nothing in common, so reciprocal rank fusion uses only the **places** in the two lists. The lesson Chunking and advanced RAG calculates an example. What to know beyond it:

- A chunk that only one search found still has a chance, but a chunk in both lists nearly always wins.
- RRF throws away how *clear* a result was. If BM25 finds the exact product code, that hit should not lose to a vague one. For recognised codes use a rule: exact match first.
- With 100 or more labelled questions you can train a weight: a × normalised BM25 + (1 − a) × normalised cosine. It can beat RRF, but it must be tuned again when a model changes.

## Stage 3: the reranker
A cross-encoder reads question and chunk **together**. So it can see that "not covered" answers another question than "covered". The price, with an assumed speed of 4 ms per pair on a GPU in batches:

| Pairs | Time |
|---|---|
| 50 | 0.2 s |
| 500 | 2 s |
| 10 million | 11 hours |

So it only gets the best candidates. Two rules follow:

1. **It cannot find what stage 1 missed.** Measure recall@50 *before* the reranker first. If the right chunk is in the first 50 in only 80% of the cases, no reranker gets beyond 80%.
2. Its score is made for sorting. If you want a limit such as "below 0.3 answer *I do not know*", choose it from labelled data for exactly this model.

A middle way is **late interaction** (ColBERT). It stores one vector per token. For each word of the question it takes the best matching word of the chunk and adds up these values. Better than one vector, faster than a cross-encoder, but it needs many times the storage.

## Which stage lost the answer?
Log the position of the right chunk after every stage. One line per test question is enough:

| Question | BM25 | Vector | Merged | Reranked | Diagnosis |
|---|---|---|---|---|---|
| "ERR_4032" | 1 | 63 | 2 | 1 | Good. Only BM25 found it |
| "money back?" | none | 4 | 9 | 2 | Good. Only vectors found it |
| "cancel within 14 days" | 12 | 8 | 5 | 31 | The reranker harmed it. Read the chunk |
| "parental leave" | none | none | none | none | Not in the index. Check parsing |

This table replaces hours of guessing. It also shows whether each stage earns its time. If BM25 never saves a question, remove it.

```real
Where: The help centre of a software company. People type error codes, product names with typing errors, and whole sentences.
Problem: After switching from keyword to vector search, sentence questions improve, but tickets about error codes double. `E-1042` and `E-1024` have nearly the same vector.
Fix: Bring keyword search back beside the vectors and merge. Recognise codes with a pattern and require an exact match for them. Keep 50 code questions in the test set forever.
Problem: The reranker improves the test score, but the first word now needs a second longer. It gets 200 candidates, each cut to 512 tokens.
Fix: Plot recall@k: from 50 to 200 candidates it rose by only 0.5 points. Send 50, limit the length, and run the reranker in batches on a small GPU. Skip it if BM25 has an exact match for a code.
```

@@lesson Hallucination and retrieval failure: find the guilty stage
"The bot hallucinates" is a complaint, not a diagnosis. In a RAG system, a wrong sentence can be born in eight places, and only one of them is the model inventing something. This lesson gives a fixed procedure.

## What a hallucination is, mechanically
The model must give **some** next token, always. If the text in the prompt does not decide it, the probabilities come from training. "Our notice period is …" is followed by "30 days" in most contracts of the world, so 30 gets a high probability, although your contract says 60. The model has no separate signal for "I looked this up" and "this sounds usual".

| Type | Example | Best defence |
|---|---|---|
| Against the source | Source says 60, answer says 30 | Check each claim against its source |
| Added to the source | A true-sounding condition that is nowhere | "Only from sources", then check claims |
| Wrong source | Correct quote from the old policy | Dates and status in the data, filters |
| Invented source | A page or paragraph that does not exist | Allow only IDs that were in the prompt, checked by code |
| Wrong combination | Price of plan A with the limits of plan B | Chunk carries its own heading, fewer similar chunks |
| Should have refused | No source answers the question | Allowed "not found", tested with such questions |

## Eight places, in the order of the data
```flow
1 Source > 2 Parsing > 3 Chunking > 4 Index sync > 5 Question rewriting > 6 Search and filter > 7 Order and cut > 8 Model
```

Take one bad answer and ask these questions from left to right. The **first "no"** is the place to repair:

1. Does the source document contain the right fact, and is it current?
2. Is the fact readable in the parsed text? Tables and scans fail here.
3. Is it complete in **one** chunk, together with what it refers to? "This does not apply to students" is useless without the sentence before.
4. Is this chunk in the index, in its newest version, with the right permissions?
5. Does the rewritten question still ask the same thing?
6. Is the chunk among the 50 candidates? If not: search without filter. If it appears now, the filter is guilty.
7. Was it still there after reranking and cutting to fit the prompt?
8. It was in the prompt, and the answer is still wrong. **Only now** is it the model or the instruction.

> A quick test splits the problem in half: put the right chunk into the prompt **by hand**. If the answer becomes right, places 1 to 7 are guilty. If it stays wrong, place 8 is.

## Attribute the errors with numbers
Example: 200 test questions, 150 answered correctly, 50 wrong. Someone walks through the 50 with the list above:

```bars
Not found in the 50 candidates: 18
Lost in reranking or cutting: 9
Broken by parsing or chunking: 8
Old or missing in the index: 6
Model ignored or changed the fact: 6
Rewriting changed the question: 3
```

Now the plan writes itself. A better model could repair at most the 6 in its row, so accuracy could rise from 75% to 78%. Better search could repair up to 18: from 75% to 84%. Without this table, most teams buy the bigger model.

## Check the claims of an answer
Before or after sending, a check can compare each claim with its source:

1. Split the answer into single claims.
2. For each claim, take the cited chunk.
3. Ask a small model one narrow question: does this text support this claim? Yes, no, or not mentioned.
4. Numbers, dates and names need no model. Code can look for them in the cited chunk.

Step 4 is cheap and finds a lot. A version that you can use directly:

```python
import re

def unsupported_numbers(answer, chunks):
    """Numbers in the answer that appear in no cited chunk."""
    find = lambda text: set(re.findall(r"\d+(?:[.,]\d+)*", text))
    known = set().union(*(find(c) for c in chunks)) if chunks else set()
    return sorted(find(re.sub(r"\[\d+\]", "", answer)) - known)

chunks = ["The notice period is 60 days to the end of a quarter."]
print(unsupported_numbers("You have 30 days [1].", chunks))     # ['30']
print(unsupported_numbers("You have 60 days [1].", chunks))     # []
```

It has limits: "two months" is not found as 60 days, and a sum that the model calculated is reported although it may be right. So treat a hit as "look again" and not as proof.

What to do when a check fails: generate once more with the hint, then remove the sentence or show only the sources. For law, medicine and money, a person decides.

## Why citations alone do not help
A link next to a sentence creates trust, but it does not prove anything. The document can exist, the page can be right, and the sentence can still say something else. So measure two values:

- **Citation precision**: how many of the citations really support their sentence?
- **Citation coverage**: how many claims have a citation at all?

An answer with four claims, three with citations, of which two support their sentence: precision 2 ÷ 3 = 67%, coverage 3 ÷ 4 = 75%.

## Teach it to refuse, and measure both sides
Of 100 questions **without** an answer in the documents, a bot refuses 70. So 30 users get an invention. You make the instruction stricter: 95 are refused. But of 400 questions **with** an answer it now refuses 60 instead of 12.

| | Before | After |
|---|---|---|
| Inventions on 100 questions without an answer | 30 | 5 |
| Needless refusals on 400 questions with an answer | 12 | 60 |

Is that better? For a pharmacy, yes. For a shop search, probably not. A refusal is a decision with a threshold, like fraud detection, so report both numbers. And refuse helpfully: show the closest documents and offer a person.

## Watch it in production
- Share of "not found" per day and per topic. A jump often means that a sync broke.
- Share of answers with unsupported numbers.
- Questions that a user asks again in other words within two minutes. That is a silent "wrong".
- A random sample of 50 answers a week, read by a person who knows the subject.

```real
Where: A law firm uses an assistant that searches judgments and drafts a short opinion with references.
Problem: The assistant cites a real judgment for a statement that the judgment rejects. The chunk held the losing party's argument, and the court's decision stood in the next chunk.
Fix: Store with each chunk which part of the judgment it is: facts, argument or decision. Prefer decisions, and give the model the whole section instead of the single chunk. Let the claim check read the full section too.
Problem: After a stricter instruction, inventions fall, but lawyers stop using the tool, because it says "not found" to every third question.
Fix: Measure needless refusals beside inventions. Lower the threshold for harmless questions, show the best three documents with each refusal, and keep the strict rule for drafts that leave the office.
Story: Stanford researchers tested commercial legal research tools with RAG in 2024. Lexis+ AI and the AI tools of Thomson Reuters gave false information in between 17% and 33% of the cases. That was better than a general chatbot, but far from "free of hallucinations". | https://arxiv.org/abs/2405.20362
```

@@lesson Full design: a RAG service for 20,000 employees
"Design a question-answering service over all documents of our company." The lesson AI system design round shows a support bot with actions. This design is about the other hard part: many documents, many permissions, and a promise about speed and freshness. All input numbers are assumptions for the exercise.

## 1. Requirements
- 20,000 employees, 5 questions each per working day.
- 1 million documents from a wiki, a file store and a ticket system. 1% change per day.
- First word within **2 seconds** for 95% of the questions.
- A changed document is searchable within **10 minutes**. A removed permission counts within **1 minute**.
- Every answer cites its sources. No sentence may come from a document that the user cannot open.

The last point is the strongest. It decides the architecture.

## 2. Numbers
| Step | Calculation | Result |
|---|---|---|
| Questions | 20,000 × 5 | 100,000 a day |
| Average in 10 hours | 100,000 ÷ 36,000 s | 2.8 per second |
| Peak | 5 × average | 14 per second |
| Answers running at the peak | 14 × 6 s | 84 at once |
| Chunks | 1 million × 10 | 10 million |
| Vectors, 1,024 dimensions, 16-bit | 10 million × 2,048 bytes | 20.5 GB |
| HNSW links, `M` = 16 | 10 million × 128 bytes | 1.3 GB |
| New chunks per day | 1% | 100,000, about 1.2 per second |

So the search index fits into the memory of **one** machine with 64 GB, plus a copy for safety. The request rate is small. The difficulty lies in permissions, freshness and quality, and not in scale. Say this in the interview: it shows that you calculate before you add servers.

## 3. The design
Writing and reading are separate. A large import may take hours, and nobody who asks a question should notice it.

```graph
node Sources 0 0 store
node Change queue 1 0 queue
node Workers 2 0
node Index 3 0.5 store
node Employee 0 2 user
node Answer API 1 2
node Retriever 2 1
node Rights 2 3 store
node LLM 3 2
Sources -> Change queue: events
Change queue -> Workers
Workers -> Index: chunks, groups
Employee -> Answer API: question
Answer API -> Retriever
Retriever -> Index: filtered search
Answer API -> Rights: groups of user
Answer API -> LLM: sources + question
```

**Writing path**: an event says "document 17 changed". A worker loads it, compares the content hash, parses, chunks, embeds and writes all chunks of the new version. Then it switches the version of document 17 in one transaction and deletes the old chunks. So no search ever sees half a document. The event is confirmed only after that. If a worker dies, the event comes back, and because chunk IDs are built from document, version and position, the repetition overwrites and does not duplicate.

Events get lost. So a nightly job compares the full list of IDs and hashes with the source and repairs differences.

**Reading path**, step by step:

```seq
Employee -> API: question + login token
API -> Rights: groups of employee 7
API -> Small model: rewrite with the last turns
API -> Index: vector + keyword search, filter by groups
API -> Reranker: question + 50 chunks
API -> Sources: may employee 7 open these 5?
API -> LLM: instructions, 5 chunks, question
LLM --> Employee: stream with citations
```

## 4. Permissions: two checks
1. **In the search**, as a filter with the groups of the user. It is fast, but the groups stored in the index can be some minutes old.
2. **Before the prompt**, for the 5 final documents, with a question to the source system. It is exact. If a document fails, it is dropped and the next one takes its place.

This gives the one-minute promise without updating 10 million chunks. The filter alone would be too old, and the check alone would be too slow for 50 candidates.

Also separate everything around it: answer cache with the groups in its key, chat history per user, traces readable only by few people. And a **title** can be secret, too. "I found something in *Closing the Pune office*, but you may not read it" is a leak.

## 5. Latency budget
A promise of 2 seconds is a budget that you distribute:

| Step | p95 |
|---|---|
| Login, limits, groups | 20 ms |
| Rewrite with a small model | 350 ms |
| Embed the question | 40 ms |
| Vector and keyword search, in parallel | 80 ms |
| Rerank 50 chunks | 200 ms |
| Check rights at the source | 60 ms |
| Build the prompt | 10 ms |
| First token of the LLM | 800 ms |
| **Sum** | **1,560 ms** |
| Reserve | 440 ms |

```timeline
unit ms
Login and rewrite: 0-370 370
Embed and search: 370-490 120
Rerank, rights, prompt: 490-760 270
First token of the LLM: 760-1560 800
User: 0-1560! waits; 1560-2000 reads
```

Two honest remarks. The sum of p95 values is usually larger than the p95 of the whole, because not everything is slow at the same time. So this is a careful estimate. And the largest steps are both model calls. The first saving is to **skip the rewrite** for the first question of a chat, because there is no history.

## 6. Cost of one answer
Invented prices per million tokens: input 2.00, cached input 0.20, output 10.00.

| Part | Tokens | Cost |
|---|---|---|
| Instructions, cached | 1,000 | 0.0002 |
| Five chunks and history | 3,000 | 0.0060 |
| Answer | 300 | 0.0030 |
| Rewrite with a small model | | 0.0002 |
| **Together** | | **0.0094** |

100,000 questions cost about **940 a day**. The chunks are nearly two thirds. So going from five chunks to four saves 0.001 per answer, about 11%, while a shorter instruction saves almost nothing, because it is cached.

## 7. When a step fails
| Step fails | How you notice | What the user gets |
|---|---|---|
| Rights system down | Errors, time limit 200 ms | **No answer from documents.** Fail closed |
| Rewrite slow | Time limit 500 ms | Search with the original question |
| Embedding service down | Errors | Keyword search only, with a note |
| Index machine down | Health check | The copy takes over |
| Reranker down | Time limit 400 ms | Merged order, 5 chunks |
| No chunk above the limit | Best score | "Not found", closest titles that may be shown, link to an expert |
| LLM slow or down | No first token after 3 s | Second model that passed the same tests, otherwise the list of sources |
| Stream breaks in the middle | No end event | The text so far, marked as incomplete, and "try again" |
| Source connector returns nothing | More than 5% to delete | Stop the sync, alert, keep the old index |
| Queue of changes grows | Age of the oldest event above 5 min | Note "documents as of 14:20", more workers |

Look at the first row. Everything else may **degrade**. Permissions may not. If you do not know what the user may read, you must not search.

## 8. Quality and operation
- 300 real questions with source page, at least 30 without an answer and 30 with a user who may **not** see the answer. The last group must be at 100%.
- Each change of prompt, model, chunk size or parser runs through this set before release.
- Dashboard: recall@50, answers per type of result, age of the index, p95 per step, cost per answer.
- An hourly test: change a test document, ask for the new word, measure how long it took. That is the only honest measurement of freshness.

## 9. What changes at ten times the size?
100 million chunks are 205 GB in 16 bits. Now you choose: more machines divided by department, or 1-bit vectors in memory (12.8 GB) with the originals on SSD for rescoring. 140 questions per second need more LLM capacity, about 840 answers at once. The permission check becomes the bottleneck, so ask the source for all 5 documents in **one** call.

> Closing sentence for the interview: "The model is one box. Most of my work goes into the other boxes: fresh data, exact rights, and a test set that tells me which box failed."

```real
Where: A group with 20,000 employees replaces its old search page. The documents lie in three systems, each with its own rules for rights.
Problem: A manager moves to another department. For a whole day the assistant still quotes salary plans from the old one, because groups are copied into the index every night.
Fix: Read the groups of the user at question time, and check the final documents at the source. Copy changed rights with priority, before changed text. Test with an account that loses a right and asks one minute later.
Problem: On Monday morning the import of 200,000 migrated files uses the same embedding service as the questions. Questions wait 6 seconds.
Fix: Separate limits: questions first, import only with what is left. Import runs from a queue and can be stopped at any time without loss.
Story: LinkedIn described in 2024 a system that answers customer service questions from past tickets. It keeps the structure of a ticket and the links between tickets as a graph, instead of cutting everything into plain chunks. After about six months of use in the team, the median time to solve an issue was 28.6% lower. | https://arxiv.org/abs/2404.17723
```

@@quiz
? A RAG bot gives a wrong answer. What should you check first?
- The temperature
+ Whether the right chunk was retrieved
- The number of GPUs
- The user's browser
! It tells you whether to fix retrieval or generation.
? You switch to a new embedding model. What must you do?
- Nothing, vectors are universal
- Embed only new documents with it
+ Re-embed all documents
- Increase the context window
! Vectors from different models live in different spaces and cannot be compared.
? Which search is best for the exact code ERR_4032?
- Vector search only
+ Keyword search such as BM25, usually in a hybrid
- A higher temperature
- A larger chunk size
! Embeddings capture meaning and often miss exact identifiers.
? What does a reranker do?
- Embeds documents faster
- Sorts documents by date
+ Rescores the retrieved candidates more accurately against the query
- Shortens the final answer
! A cross-encoder reads query and chunk together. It is slower, so it runs only on the top candidates.
? How does a chat application "remember" earlier messages?
- The model updates its weights
+ The app sends the earlier messages again
- The tokenizer stores them
- The GPU caches the user forever
! Model calls are stateless. The history is part of each request.
? Company policy changes every week. What is the best way to keep answers current?
- Fine-tune weekly
- Raise max tokens
+ RAG over the policy documents
- Use few-shot examples only
! Updating an index is quick, and answers can cite the source. Fine-tuning is poor at keeping facts fresh.
? Where should document permissions be enforced in RAG?
- In the system prompt
- In the final answer
+ In the retrieval query
- In the embedding model
! Text a user may not see must never reach the model.
? What does faithfulness measure?
- Whether the user liked the answer
+ Whether the claims are supported by the retrieved context
- Whether the answer is short
- Whether the model is open source
! An answer can be relevant and still unsupported, which is a hallucination.
? What does raising the temperature do?
- Makes the model faster
- Adds knowledge
+ Makes less likely tokens more probable to be chosen
- Increases the context window
! It flattens the probability distribution, giving more variety.
? About how much memory do 1 million 1,536-dimension float32 vectors need?
- 60 MB
- 600 MB
+ 6 GB
- 60 GB
! 1,000,000 × 1,536 × 4 bytes is about 6.1 GB, before the index.
? What is a known weakness of using an LLM as a judge?
- It cannot read text
+ It may prefer longer answers or the first option
- It works only offline
- It needs labelled GPUs
! Use a clear rubric, swap the order of options, and compare with human labels.
? A model flags 25 payments. 15 are really fraud, and 5 other frauds are missed. What is the recall?
- 60%
- 67%
+ 75%
- 98%
! Recall = found ÷ all real fraud = 15 ÷ (15 + 5) = 75%. Precision is 15 ÷ 25 = 60%.
? Training accuracy is 99% and validation accuracy is 71%. What is the most likely problem?
- Underfitting
+ Overfitting
- The learning rate is zero
- The test set is too large
! A big gap between training and validation scores means the model memorised details that do not generalise.
? Which is an example of data leakage?
- Training for too many epochs
- Using a small validation set
+ Scaling with statistics computed before the split
- Shuffling the training examples
! The scaling values then contain information from the validation or test data, so scores look better than they are.
? How does a BPE tokenizer usually handle a word it never saw?
- It drops the word
+ It splits it into known smaller pieces
- It asks the model for a new token
- It replaces it with the closest known word
! Merges learned from frequent pairs are applied, and what remains stays as smaller pieces or bytes.
? Token probabilities are 0.50, 0.30, 0.15 and 0.05. With top-p = 0.75, how many tokens stay in the pool?
- 1
+ 2
- 3
- 4
! 0.50 + 0.30 = 0.80, which reaches 0.75, so sampling uses the first two after rescaling.
? Why are attention scores divided by the square root of the key dimension?
- To save GPU memory
- To hide future tokens
- To add position information
+ To stop softmax becoming too sharp
! Large dot products push almost all weight to one token and make gradients tiny.
? What does the causal mask do in a decoder-only model?
+ Hides later tokens from earlier ones
- Hides rare tokens from the output
- Removes padding from the vocabulary
- Blocks unsafe words in the answer
! Future positions get weight 0, so the model cannot copy the token it must predict.
? A model needs 128 KiB of KV cache per token. About how much does an 8,192-token chat need?
- 128 MiB
- 512 MiB
+ 1 GiB
- 8 GiB
! 8,192 × 128 KiB = 1,048,576 KiB = 1 GiB, for each active conversation.
? Vector b is replaced by 2b. What happens to its similarity with a?
- Both cosine and dot product double
+ Cosine stays the same, dot product doubles
- Cosine doubles, dot product stays the same
- Neither of them changes
! Cosine divides by the lengths, so only direction matters.
? What does raising `ef_search` in an HNSW index do?
- Rebuilds the graph with more links
- Lowers memory and lowers recall
+ Improves recall but makes queries slower
- Changes the distance function used
! More candidates are explored per query. `M` and `ef_construction` affect the graph itself.
? What is embedded for the search in HyDE?
- The chat history in full
+ A hypothetical answer written by the model
- The title of every document
- A list of keywords from the user
! An answer often looks more like the documents than a short question does. The invented text is not shown to the user.
? There are 3 relevant chunks. The top 5 results contain 2 of them, first at position 2. Which set is right?
- Precision 0.67, recall 0.40, RR 1.0
- Precision 0.40, recall 0.40, RR 0.5
+ Precision 0.40, recall 0.67, RR 0.5
- Precision 0.67, recall 0.67, RR 0.2
! Precision = 2/5, recall = 2/3, reciprocal rank = 1/2.
? An answer repeats an outdated policy exactly as the retrieved chunk states it. How would you score it?
- Not faithful, but correct
- Faithful and correct
- Neither faithful nor correct
+ Faithful, but not correct
! Faithfulness compares the answer with the sources. The source itself is wrong, so fix the index.
? Which model type is the usual choice for creating text embeddings for search?
+ An encoder that reads left and right context
- A decoder with a very high temperature
- An image generation model
- A tokenizer without any neural network
! Many embedding models are BERT-style encoders, although some newer ones are built from decoder models.
? A PDF page clearly shows text, but the parser returns 6 characters. What is the most likely reason?
- The chunk size is too small
+ The page is a scanned image
- The embedding model is outdated
- The vector index is full
! The page has no real text layer. Send it to OCR or a vision model, and flag it instead of indexing almost nothing.
? A sync job finds changed rights, deleted files and changed text. Which order is safest?
- Changed text, deleted files, changed rights
- Deleted files, changed text, changed rights
+ Changed rights, deleted files, changed text
- The order does not matter if all three finish
! Rights and deletions are quick and protect data. Embedding is slow and may fail, so it must not delay them.
? A source connector suddenly returns zero documents. What should the nightly sync do?
- Delete the whole index, because the source is empty
- Build a new index from the empty list
- Re-embed the old documents with a new model
+ Stop and alert, because so many deletions are suspicious
! An expired password or a failed request looks like an empty source. A limit on deletions prevents a disaster.
? Orders are joined to their items, and then `SUM(orders.total)` is computed. What goes wrong?
+ Orders with several items are counted several times
- Orders with several items are left out
- The database returns a syntax error
- The total is rounded to whole numbers
! The join repeats the order row for each item. The query runs and returns a wrong number, called fan-out.
? What is the strongest protection against a text-to-SQL bot that tries to delete data?
- A prompt that says "only write SELECT"
- A check that the text starts with SELECT
+ A database user that only has SELECT rights
- A temperature of 0
! Database rights hold whatever the model writes. In PostgreSQL even a query that starts with WITH can delete rows.
? How should you score generated SQL against a trusted query?
- Compare the text character by character
+ Compare the result rows on a fixed copy of the data
- Count how many keywords they share
- Check only that it runs without an error
! Many different queries are correct, and wrong queries often run. The returned rows are what matters.
? A support bot costs 320 a day for 20,000 conversations and solves 45% of them. What is the cost per solved conversation?
- About 0.007
- About 0.016
+ About 0.036
- About 0.45
! 45% of 20,000 is 9,000, and 320 ÷ 9,000 is about 0.036. Dividing by all conversations gives 0.016, which hides the failures.
? In a returns bot, who should decide whether the 30-day limit is met?
- The model, with the policy in its prompt
- The customer, by confirming the date
- A second model that judges the first
+ Normal code that compares the dates
! A fixed rule needs the same result every time. The model can explain the decision to the customer.
? A bot is right on 82% of English and 62% of Hindi questions. The report says "78% overall". What is the main problem?
- 78% was calculated incorrectly
+ The average hides a group that gets worse help
- Hindi questions should be removed from the test
- The English score is too high to be true
! Report results per group. Then collect more Hindi questions and look for the cause.
? An HNSW search with `ef_search` = 10 misses a true neighbour, and with 100 it finds it. Why?
- The larger value rebuilds the graph with more links
- The larger value compares with every stored vector
+ It remembers more points and can leave a dead end
- It uses more exact numbers for the distances
! The search keeps the best points seen so far. With a longer list it still opens points that look worse at first but lead to the target.
? An IVFFlat index is created on an empty table, and a million rows are loaded afterwards. What is the problem?
+ The cluster centres were not learned from real data
- The rows are not in the index at all
- The vectors are stored with fewer bits
- Exact search no longer works on this table
! Centres are learned when the index is built. Load the data first, then create the index, and rebuild if the data changes a lot.
? 768 numbers of 32 bits are stored with product quantization in 96 parts and 256 entries each. How large is one vector?
- 768 bytes
- 384 bytes
- 256 bytes
+ 96 bytes
! 256 entries need one byte per part, so 96 bytes and not 3,072. The code tables are shared by all vectors.
? Why does PQ search usually rescore the best 100 with the original vectors?
- To apply the permissions of the user
+ Because distances from the short codes are only rough
- Because the codes cannot be sorted
- To save the memory of the originals
! The codes are good enough to find candidates, but not to order the top results. Only a few originals have to be read.
? In BM25, which word of the question gives the most points when it matches once?
- The longest word
- The first word of the question
+ The word found in the fewest documents
- The word found in the most documents
! Rare words separate documents. A word that is everywhere says almost nothing.
? Recall@50 of the first search is 80%. What can the best possible reranker reach for recall@5?
+ At most 80%
- Up to 95%
- Exactly 100%
- At most 50%
! A reranker only sorts what it receives. If the chunk is not among the 50, it is lost.
? You put the right chunk into the prompt by hand, and the answer becomes correct. What do you know now?
- The model is too weak for the task
- The instruction is unclear
- The temperature is too high
+ The fault lies before the model
! With the right text the model works. So look at source, parsing, chunking, index, rewriting, search and cutting.
? A stricter instruction reduces inventions from 30 to 5 and raises needless refusals from 12 to 60. What is the right conclusion?
- The change is better, because inventions are worse
- The change is worse, because more users are affected
+ It depends on the cost of each error in this product
- The test is broken, because both numbers changed
! Refusing is a decision with a threshold. For medicine you accept more refusals than for a shop search.
? The permission system does not answer. What should a company search assistant do?
- Search with the groups from yesterday
- Search only documents with harmless titles
- Search everything and warn the user
+ Give no answer from documents
! Other steps may degrade. If you do not know what the user may read, a search can leak secrets.
? A document is changed from version 3 to 4 while people search. How do you avoid answers from half a document?
- Delete the old chunks first, then write the new ones
+ Write all new chunks, then switch the version at once
- Stop all searches during the update
- Overwrite the chunks one by one
! Until the switch, everyone sees version 3 completely, then version 4 completely. The old chunks are removed afterwards.
@@qa
? {0-1*} Explain RAG and why you would use it.
! At question time you retrieve relevant text and include it in the prompt, so the model answers from it. It adds private and current knowledge without training, allows citations, and lets you control access. The hard part is retrieval quality: parsing, chunking, hybrid search and reranking.
? {1-2} RAG or fine-tuning?
! RAG for knowledge, fine-tuning for behaviour. Use RAG when facts change or need citations. Fine-tune when you need a consistent format or style, or want a smaller, cheaper model for a narrow task. Try prompting first, and note that they can be combined.
? {1-2*} How do you choose a chunk size?
! Look at the documents and the questions. Start around 500 tokens with some overlap and split on headings. Build an evaluation set, measure recall@k for a few sizes, and pick by data. Consider parent-child retrieval when small chunks match well but lack context.
? {0-1*} How do you reduce hallucinations?
! Ground the answer in retrieved sources, require citations, allow "I don't know", and lower randomness where supported. Validate output with code when you can. Measure faithfulness on an evaluation set. Add human review for high-risk cases, because the risk never becomes zero.
? {2-3*} How would you cut the cost and latency of an LLM feature?
! Measure tokens per step first. Use a smaller model for simple requests, shorten prompts and retrieved context, use prompt caching for stable prefixes, cache repeated answers, limit output, run calls in parallel, and batch offline work. Stream so users see text early. Confirm with evals that quality holds.
? {0-1*} Explain attention simply.
! For each token the model builds a query, a key and a value. It compares the query with the keys of the visible tokens to get weights, then mixes their values by those weights. So each token gathers information from the most relevant others. Multiple heads look for different relationships.
? {2-3*} Design a question-answering bot over company documents.
! Ingestion: connectors, parsing, chunking with permissions, embeddings, stored in pgvector with keyword search. Query: authenticate, rewrite the question, hybrid search filtered by permission, rerank to 5, answer with citations, stream. Add an evaluation set, feedback, tracing, re-indexing on document change, and a clear "not found" answer.
? {0-1*} What is the difference between supervised and unsupervised learning?
! Supervised learning uses examples with correct answers. The model learns to map input to label, for example an email to spam or not spam. It covers classification, which predicts a category, and regression, which predicts a number.

Unsupervised learning has no labels. It looks for structure, for example grouping customers with k-means or reducing dimensions with PCA.

LLM pre-training is usually called **self-supervised**: the text has no human labels, but the next token acts as the label. So it uses the method of supervised learning without the labelling cost.
? {0-1*} What is overfitting, and how do you detect and reduce it?
! The model learns noise and details of the training data, so it does well there and badly on new data. I detect it by comparing training and validation scores: a large or growing gap is the sign.

To reduce it: get more or more varied data, use a simpler model, add regularisation or dropout, stop training when validation loss starts to rise, and use cross-validation to choose settings.

Underfitting is the opposite. Both scores are poor, so I need a stronger model, better features or longer training. In LLM fine-tuning, overfitting shows as copying training phrases and getting worse at general tasks.
? {0-1*} Explain precision, recall and F1. When do you prefer each?
! Precision asks: of the items I flagged, how many were right? It is TP ÷ (TP + FP). Recall asks: of the real cases, how many did I find? It is TP ÷ (TP + FN). F1 is their harmonic mean, so it is low if either is low.

I choose by the cost of a mistake:

- **Recall** when a miss is expensive: disease screening, fraud, unsafe content.
- **Precision** when a false alarm is expensive: blocking a customer, sending mail to spam.

There is a trade-off, controlled by the threshold. In a RAG system the same words describe retrieval: how many returned chunks were relevant, and how many relevant chunks were returned.
? {0-1*} Your fraud model has 98% accuracy. Is it good?
! I cannot tell from that number. If only 2% of payments are fraud, a model that always says "not fraud" also gets 98% and catches nothing.

I would ask for the confusion matrix, then look at precision and recall for the fraud class and at the precision-recall curve. I would also compare with a simple baseline and put a money value on missed fraud and on blocked good customers.

To improve the model I might use class weights, resample the **training** data only, collect more fraud examples, or move the threshold. The test set must keep the real class balance.
? {0-1*} Why do we split data into training, validation and test sets? What is data leakage?
! Training data teaches the model. Validation data helps me choose settings. The test set is used at the end, for an honest estimate on unseen data. If I tune on the test set, the result becomes too optimistic.

Leakage is when training sees information it would not have in real use. Examples: fitting a scaler on all data before the split, the same customer in both sets, or a random split of time-based data. I prevent it by splitting first, fitting preprocessing on training data only, grouping by user, and splitting by time when time matters.
? {0-1*} What is the difference between a parameter and a hyperparameter?
! Parameters are learned from data during training: weights and biases. An "8B" model has 8 billion of them. Hyperparameters are set before or outside training by a person or a search: learning rate, batch size, number of layers, LoRA rank.

I tune hyperparameters on the validation set, never on the test set. Note that temperature and top-p are neither: they are **inference settings**. They change how tokens are chosen and leave the weights untouched.
? {1-2*} Explain the bias-variance trade-off.
! Bias is error from a model that is too simple and misses the pattern. Variance is error from a model that reacts too much to the exact training sample. A straight line through curved data has high bias. A very deep decision tree has high variance.

Making a model more flexible usually lowers bias and raises variance, so I look for the point where validation error is lowest. More data and regularisation mainly reduce variance. Bagging also reduces variance, while boosting mainly reduces bias.

Very large neural networks do not always follow the classic U-shaped curve, so I trust the validation score rather than the parameter count.
? {0-1} How does a neural network learn? Explain backpropagation simply.
! It makes a prediction, and a loss function measures how wrong it is. **Backpropagation** uses the chain rule to work out, from the last layer to the first, how much each weight contributed to that loss. Those numbers are the gradients. An **optimizer** such as Adam then moves each weight a small step in the direction that lowers the loss. This repeats over many batches.

The learning rate sets the step size. Too high and the loss jumps around or explodes. Too low and training is very slow. Non-linear activation functions are needed, because without them several layers equal one linear layer.
? {0-1*} What is tokenization, and why does it matter?
! It splits text into pieces from a fixed vocabulary and turns them into numbers. Most LLMs use subword methods such as BPE, which learns frequent character pairs and joins them. Common words become one token, and rare words become several, so there is no need for an "unknown" word.

It matters for practical reasons. Tokens decide cost, speed and what fits in the context window. Some languages, code and long IDs use more tokens. The model does not see letters directly, which is why spelling and counting letters can fail. And I must count tokens with the tokenizer of the model I use.
? {0-1*} What are embeddings?
! An embedding is a list of numbers that represents a piece of text, an image or another item, so that similar meanings are close together. An embedding model is trained to pull matching pairs together and push others apart.

I use them for semantic search, RAG, clustering, recommendations and duplicate detection. To compare them, cosine similarity is the usual choice.

Do not mix up two things: *token embeddings* are the first layer inside an LLM, one vector per token. *Text embeddings* for search are one vector for a whole sentence or chunk, from a model built for that.
? {0-1*} What is a context window, and what happens when you exceed it?
! It is the maximum number of tokens the model can handle in one request: system prompt, history, retrieved text and usually the output too.

If I exceed it, the result depends on the tool. Many hosted APIs return an error. Some local servers silently drop text, often the oldest part, and the model "forgets" its instructions. That is harder to notice.

So I count tokens before the call, reserve space for the answer, keep the last turns in full, summarise older ones, and retrieve only relevant text. A big window is not a reason to fill it: cost and latency rise, and details in the middle may be missed.
? {0-1*} What is temperature? How does it differ from top-p and top-k?
! All three control how the next token is chosen.

- **Temperature** changes the shape of the distribution. Low makes the top token even more likely, high makes the options more equal.
- **Top-k** keeps only the k most likely tokens.
- **Top-p** keeps the smallest group whose probabilities add up to p, so the group size changes with the model's confidence.

For extraction I use a temperature near 0. For creative text I raise it. It is common to tune only one of temperature and top-p, so the effect is easy to understand. None of them adds knowledge. Some reasoning models do not accept these settings.
? {0-1*} Compare zero-shot, few-shot and chain-of-thought prompting.
! | Method | What I give | Use it when |
|---|---|---|
| Zero-shot | Only the instruction | The task is common and clear |
| Few-shot | Two to five solved examples | I need an exact format or have unusual labels |
| Chain of thought | Space to reason before the answer | Several steps, such as arithmetic or rules |

I start with zero-shot, because it is short and cheap. If the format varies, I add examples that cover edge cases, with balanced labels, since the model may copy a pattern in them. For multi-step tasks I ask for reasoning first and the answer in a separate field. Reasoning models already think internally, so forcing steps may add cost without gain.
? {1-2} What is ReAct prompting?
! ReAct means *reason and act*. The model alternates between a thought, an action such as a tool call, and an observation, until it can answer.

```
Thought: I need the order date first.
Action: get_order(id=42)
Observation: ordered 3 May, status delivered
Thought: The refund limit is 30 days, so check today's date.
Action: today()
Observation: 20 May
Answer: Yes, you can still ask for a refund.
```

Each step uses real data, so there is less guessing than with reasoning alone. The early versions parsed this text. Today most agents use native tool calling, which returns structured arguments, but the loop is the same. I add a step limit, because the loop may not end by itself.
? {1-2*} What is the difference between BERT and GPT?
! BERT is an **encoder**. It sees words on both sides and is trained to fill in hidden tokens (masked language modelling). It gives good representations, so it suits classification, named entity recognition, embeddings and reranking.

GPT is a **decoder**. It sees only earlier tokens and is trained to predict the next one, which is called autoregressive. So it suits generating text, and with prompting it handles many other tasks.

T5 has both parts: an encoder reads the input and a decoder writes the output. In practice, a small encoder is still a good choice for a high-volume classifier, because it is much cheaper and faster than an LLM.
? {1-2*} Why do transformers need positional encoding?
! Attention compares every token with every other and does not know their order. Without position, "the dog bit the man" and "the man bit the dog" would produce the same set of token representations.

So position information is added. The first transformer added fixed sine and cosine patterns to the embeddings. BERT learned one vector per position, which limits it to the trained length. Many current LLMs use **RoPE**: it rotates queries and keys by an angle based on position, so the attention score depends on relative distance. RoPE can also be scaled to support longer contexts, usually with some extra training.
? {1-2*} What is the KV cache, and what does it cost?
! When a model generates text, each new token must attend to all earlier ones. Their keys and values do not change, so the server keeps them instead of computing them again. Without it, every step would process the whole text again.

The cost is memory, which grows with context length and with the number of users. For a model with 32 layers, 8 KV heads of size 128, and 16-bit numbers, it is 128 KiB per token, so 1 GiB for 8,192 tokens per user.

That often limits how many users a GPU can serve. Options: shorter contexts, a quantized cache, models with fewer KV heads, or a server such as vLLM, which manages the cache in pages.
? {1-2} Why is the first token slow and the rest faster?
! There are two phases. **Prefill** reads the whole prompt and fills the KV cache. Nothing is shown to the user until it finishes. **Decode** then produces tokens one at a time and only has to process the newest token each step.

So a long prompt mainly hurts time to first token, and a long answer mainly hurts total time. Queueing, model loading and retrieval also add to the wait before the first token.

To improve it: shorten the prompt, use prompt caching for the fixed start, keep the model loaded, and stream. To improve the total: limit the output length, or use a smaller or quantized model.
? {1-2*} What are pre-training, instruction tuning and RLHF?
! **Pre-training** predicts the next token on a huge amount of text. The result knows language and many facts, but it only continues text. **Instruction tuning** (supervised fine-tuning) trains on pairs of instruction and good answer, so the model follows requests.

**RLHF** then uses human preferences. People compare answers, a reward model learns their choices, and reinforcement learning moves the LLM towards higher reward. **DPO** gets a similar effect directly from the preference pairs, without a separate reward model, so it is simpler to run.

A risk is that the model learns what *looks* good, such as long or flattering answers. I would check that with evals.
? {0-1*} Cosine similarity or dot product: which should you use? Calculate cosine for [1, 2] and [2, 1].
! Cosine compares direction only. The dot product also depends on length. If vectors are normalised to length 1, they give the same ranking, and the dot product is quicker. I follow the embedding model's documentation, because the model was trained for one of them.

The calculation: dot product = 1×2 + 2×1 = 4. Each length is √5, so the product of the lengths is 5. Cosine = 4 ÷ 5 = **0.8**.

```python
import numpy as np
a, b = np.array([1, 2]), np.array([2, 1])
print(a @ b / (np.linalg.norm(a) * np.linalg.norm(b)))   # about 0.8
```
? {1-2*} What is hybrid search? How do you combine the two result lists?
! It runs keyword search, usually BM25, and vector search together. Keywords find exact codes, names and numbers. Vectors find the same meaning in different words. Each covers the other's weakness.

The scores are on different scales, so adding them directly is wrong. I use **reciprocal rank fusion**: each list gives a chunk 1 ÷ (60 + rank), and I add those up. Chunks found by both rise to the top. Another way is to normalise the scores and use a weight, but that needs tuning. Then I rerank the merged top 20 to 50.
? {1-2*} Why use a reranker? Why not use it for the whole search?
! The first search uses a **bi-encoder**: question and chunk are embedded separately, so chunk vectors can be prepared in advance and searched fast. But the model never sees both texts together, so it can miss detail.

A **cross-encoder** reads the question and one chunk together and gives a relevance score. That is more accurate, but it needs one model run per pair and nothing can be prepared in advance. Running it on a million chunks for every question would be far too slow and expensive.

So I use two stages: fast search gets about 50 candidates, and the reranker chooses the best 5. It cannot recover a chunk the first stage missed, so I check recall@50 first.
? {1-2} How does approximate nearest neighbour search work? Compare HNSW, IVF and flat.
! | Index | How | Choose it when |
|---|---|---|
| Flat | Compares with every vector, exact | Small data, or as the reference |
| IVF | Clusters vectors and searches the nearest clusters | Very many vectors, often together with compression, data is fairly stable |
| HNSW | Walks a layered graph from far to near | Fast queries and high recall, enough RAM |

Approximate means it may miss a true neighbour. I can move the balance: `nprobe` for IVF, `ef_search` for HNSW. I would run a sample of queries on both the flat index and the ANN index and measure how many results match. For a few tens of thousands of vectors, flat search is often fast enough and removes a tuning problem.
? {2-3*} What is agentic RAG? When would you not use it?
! In classic RAG the path is fixed: search once, then answer. In agentic RAG the model has search as a tool. It decides whether to search, writes the query, judges the results, and searches again or uses another source, such as SQL.

It helps with multi-step questions like "Which of our suppliers broke their contract terms last month?", because the second search depends on the first.

I would not use it for simple lookups. It adds model calls, latency and cost, and it is harder to test because the path changes. A good middle way is a router: simple questions take the fixed path, complex ones go to the agent with a limit on steps.
? {2-3*} Models now accept very long contexts. Is RAG still needed?
! Often yes. Reasons:

- **Size**: a company's documents can be far larger than any window.
- **Cost and speed**: every token is processed for each question, although prompt caching reduces this.
- **Permissions**: retrieval can filter by user. One big prompt cannot.
- **Freshness and citations**: an index is easy to update and points to the source.
- **Accuracy**: details in the middle of a long context can be missed.

But for a few stable documents that fit, putting them in the prompt is simpler and avoids retrieval errors. The two also combine well: retrieve whole sections instead of tiny chunks and let the longer window hold them.
? {1-2*} A RAG bot must handle follow-up questions like "and how much does it cost?" How?
! The search has no memory, so embedding "how much does it cost" finds nothing useful. I add a **rewriting step**: a small, fast model gets the last few turns and the new message and returns a standalone question, such as "How much does the Pro plan cost?" I search with that.

For the answer I send the recent turns, the retrieved chunks and the question. I keep the history short and summarise older turns. I skip the rewrite for the first message to save time.

If the question is still vague, the bot should ask one clarifying question instead of guessing. I log both versions of the question, because bad rewrites are a common hidden cause of bad retrieval.
? {2-3*} Your bot's answers look confident, but the citations do not support them. How do you debug this?
! I take 20 to 30 bad cases and read the full trace: question, rewritten question, chunks, prompt and answer. Then I sort them.

1. **The chunk is missing**: a retrieval problem. The model filled the gap from its own knowledge.
2. **The chunk is there but ignored**: too many chunks, bad order, or a weak instruction.
3. **The wrong label was cited**: a formatting problem. Use short IDs and check in code that each cited ID was in the prompt.
4. **The source itself is wrong or old**: a data problem.

Then I add a rule to answer only from sources, an allowed "not found" answer, a minimum relevance score, and a check of claims against sources. I measure faithfulness before and after.
? {2-3*} Two retrieved documents contradict each other. What should the system do?
! First, prevent it: store version, date, status and owner as metadata, remove replaced versions from the index, and filter for the current one. Many conflicts are just an old PDF nobody deleted.

When a conflict remains, I apply a business rule, for example official policy beats a wiki page, and newer beats older. I pass the source type and date with each chunk so the model can use them.

If the rule does not decide, the answer should say so: "The 2026 policy says 14 days, the FAQ page says 30." It cites both, and it does not mix them into one false answer. For legal or medical topics I send it to a person. I also report the conflict to the document owner.
? {2-3*} RAG answers take 8 seconds. How would you bring that down without losing quality?
! I measure each step first, at p50 and p95: rewrite, embedding, search, rerank, time to first token, generation. An example breakdown could be: rewrite 1 s, search 0.3 s, rerank 1.2 s, first token 2 s, output 3.5 s. Then I work on the largest parts:

```bars
Output: 3.5 s
First token: 2.0 s
Rerank: 1.2 s
Rewrite: 1.0 s
Search: 0.3 s
```

- Stream the answer, so the wait feels like the time to first token.
- Skip the rewrite when there is no history, or use a smaller model.
- Rerank 30 candidates instead of 100, and send 4 chunks instead of 10.
- Shorten the output and use prompt caching for the fixed part.
- Run keyword and vector search in parallel.
- Cache answers for repeated questions, with the user's permissions in the cache key.

After each change I run the evals again.
? {1-2*} How do you keep a RAG index up to date when documents change every day?
! I treat it as a sync job, not a one-time load. Each document has a stable ID and a hash of its content. On a change event or a schedule:

1. New hash: parse, chunk and embed it, then replace the old chunks in one transaction.
2. Same hash: skip it.
3. Deleted, or permissions changed: update or delete the chunks **immediately**.

I store the embedding model name and the version with each chunk. For a new embedding model I build a second index, compare it on the evaluation set, and then switch over.

I also monitor it: age of the last successful sync, failed documents, and number of chunks. Deletion is the part people forget, and then the bot quotes a removed policy.
? {1-2} Do you always need a vector database for RAG?
! No. Retrieval can use any method that finds the right text. Good alternatives:

- **Keyword search** in PostgreSQL or Elasticsearch, strong for codes and names.
- **SQL**, for numbers and structured data.
- **An API call**, for live data such as order status.
- **The whole document in the prompt**, when it is small.
- **NumPy or FAISS in memory**, for a few thousand chunks.

A dedicated vector database makes sense with many vectors, high query volume, or frequent updates. If the team already runs PostgreSQL, pgvector is a simple first step. I would start with the simplest option that reaches the recall I need.
? {2-3} A colleague reports that a new prompt raised accuracy from 70% to 76% on 50 examples. Do you ship it?
! Not yet. The gain is 3 questions out of 50. With so few examples the standard error is about 6.5 points, so it could be chance.

I would look at the individual cases: maybe 8 became right and 5 became wrong. The 5 matter, especially if they are in an important category. I would run both prompts several times, add more examples, and check whether the prompt was tuned on the same 50 questions, which would be leakage.

I would also compare cost, latency and safety tests. If it still looks better, I release it to a small share of traffic, watch feedback and errors, and keep the old version ready.
? {2-3} What happens if you change the embedding model but forget to re-index the old documents?
! If the new model has a different number of dimensions, most databases return an error, and that is the lucky case. If the dimension is the same, everything runs and the results are close to random, because the two models use different spaces. Nothing crashes. Users simply see bad answers.

If only new documents use the new model, search quality is mixed and even harder to notice.

To prevent it, I store the model name and version with the index and refuse queries that do not match. I migrate by building a new index beside the old one, testing recall, switching, and keeping the old one for rollback. A small set of known questions run every hour would also catch it.
? {1-2} Why can adding more chunks make a RAG answer worse?
! More chunks raise the chance that the right text is included, but they also add noise. The model may use a similar but wrong passage, mix two products, or miss a detail in the middle. The request is also slower and costs more.

I plot quality against the number of chunks on my evaluation set. Usually recall keeps rising a little while answer quality stops improving or falls. I stop there. Then I improve the order with a reranker and remove near-duplicates, rather than sending more.
? {1-2} A search with a permission filter returns two results when you asked for ten. Why?
! The approximate index probably found its nearest candidates first, and the filter removed most of them afterwards. If the user may see 2% of the documents, few of 40 candidates survive.

Options:

- Use a database that filters **during** the search, or iterative scans that continue until enough rows are found.
- Raise the number of candidates, such as `ef_search`.
- Partition the index by tenant when tenants are clearly separate.
- For a very selective filter, use a normal index on the filter column and compare the few remaining rows exactly.

It could also be correct: maybe only two documents are visible to this user. I check with an exact search.
? {2-3} How do you keep the data of different customers separate in one RAG system?
! The tenant comes from the verified login, never from the question or from the model. There are three levels:

| Level | Good | Bad |
|---|---|---|
| Filter on a tenant column | Cheap, simple | One forgotten filter leaks data |
| Partition or collection per tenant | Faster, easy to delete | More objects to manage |
| Database per tenant | Strongest separation | Cost and operations |

I put the filter in one shared function or in database row-level security, so a developer cannot forget it. The same rule applies to caches, chat history, traces and evaluation data. An automated test logs in as tenant A and searches for a unique phrase that exists only for tenant B.
? {1-2} How do you handle tables and scanned PDFs in RAG?
! First I look at the parsed text, because this is where most errors start. A table read line by line loses the link between a number and its column.

- **Tables**: use a layout-aware parser, keep the header with every piece, or write each row as "Plan: Pro, price: 20, users: 5". Large tables belong in SQL.
- **Scans**: run OCR, or use a vision model that returns Markdown. Store the page number, so a person can check the original.
- **Two columns, headers and footers**: check the reading order and remove repeated lines.

I keep a small set of difficult pages with the correct text and test every parser change on it. If a page has very little text, I flag it instead of indexing it silently.
? {1-2} Why might the same prompt give different answers at temperature 0?
! Temperature 0 means "take the most likely token". But the scores can differ slightly between runs. Requests share batches with other users, work is split across processors, and floating-point addition depends on order. When two tokens are almost equal, the other one may win, and everything after it changes. The provider may also have changed the model or its servers.

So I do not promise identical output. A `seed`, where it exists, helps but is usually best effort. If I need the same answer for the same input, I store the first answer in a cache. In tests I check the facts or the JSON fields, not the full text.
? {1-2} What is a mixture-of-experts model, and does it need less memory?
! Each layer contains several expert networks and a router. For every token the router activates only a few experts. So the **compute** per token follows the active parameters, which makes it fast for its total size.

It does **not** need less memory, because every expert must be loaded and ready. A model with 100 billion parameters in total and 15 billion active needs memory for 100 billion. This is why I ask for both numbers before I plan hardware.
? {1-2} When would you use a reasoning model, and when not?
! I use one when the task needs several dependent steps: planning, difficult code, mathematics, or rules with many exceptions. The model spends extra tokens on thinking before it answers.

I avoid it for simple classification, extraction and short chat, where the extra seconds and cost bring little. A useful design is a router: a small, fast model for most requests and a reasoning model for the hard ones. I decide with an evaluation set, measuring correct answers, time and cost together. I also set a limit for thinking, because it can use up the output budget.
? {0-1} What is the difference between L1 and L2 regularisation?
! Both add a penalty on the weights to the loss, to reduce overfitting. L1 adds the sum of absolute values. It can make weights exactly zero, so unimportant features disappear. L2 adds the sum of squares. It shrinks all weights smoothly but rarely to zero.

I choose L1 when I expect only a few useful features and want a simple model. I choose L2 as the usual default, and it handles related features more calmly. The strength is a hyperparameter that I tune on validation data. Features should be scaled first, or the penalty is unfair to features with small units.
? {0-1} What does ROC-AUC measure? When is it misleading?
! It is the probability that the model gives a random positive example a higher score than a random negative one. 0.5 is guessing and 1.0 is perfect ordering. It does not need a threshold, so it is good for comparing models.

It can mislead when positives are very rare. Suppose there are 100 frauds in 100,000 payments. A false positive rate of 1% sounds small, but it means about 1,000 false alarms against at most 100 real frauds. So I also show precision and recall at the threshold we would really use.
? {1-2} You have no labelled data. How do you build an evaluation set for a RAG bot?
! I start with real questions: support tickets, search logs, or an hour with the future users. About 50 varied ones are a good start. For each I store the correct source page and the facts the answer must contain, checked by someone who knows the subject.

To grow it, I let a model write questions from the documents and a person removes bad ones. I ask for different wording, because generated questions tend to copy the text and make search look too good.

I add questions with no answer in the documents, questions with typing errors, and follow-ups. I keep part of the set unseen while tuning. Later, every production failure becomes a new case.
? {1-2} How do you ingest a folder with 10,000 mixed documents for RAG?
! I first look at a sample of about 50 and group them: real text, scans, tables, slides. Then I build a route for each group: a text parser, a layout-aware parser for tables, and OCR or a vision model for scans.

Each file gets a stable ID, a content hash, a source link, a date and the groups that may read it. Before indexing, quality checks stop pages with almost no text, broken characters or uneven tables, and put them on a list for a person.

The job must be safe to repeat: the same input gives the same IDs, so a restart creates no duplicates. I run files through a queue with a few workers, so one bad file does not stop the rest. At the end I report how many files were indexed, skipped and failed. "We loaded everything" without that number is usually not true.
? {1-2} Would you use RAG to answer "how many orders were cancelled last month?"
! No. RAG finds similar text and gives the model a few pieces. A count needs **all** the rows, and a language model should not add up numbers from chunks.

I would let the database compute it. For common questions I offer tested queries with parameters, and the model only picks one and fills in the month. For open questions I use text-to-SQL on a few clear views, with a read-only user, a time limit and a row limit.

The answer shows the period and the filters used, because "cancelled" may have several meanings. If the user then asks **why** it rose, documents such as incident reports become useful, and that part is RAG.
? {1-2} Your text-to-SQL bot returns wrong numbers without any error. How do you find the cause?
! I compare its query with a trusted one on the same data and look at the difference. The usual causes are:

1. **Fan-out**: a join repeats rows, so a sum is too high.
2. **Definition**: cancelled or test orders are included.
3. **Time**: the wrong time zone, or an end date that cuts off the last day.
4. **Wrong table**: two tables have similar names, and one is old.
5. **NULL values** that a filter silently removes.

The fix is mostly in the data layer, not in the prompt. I create views with the official definitions and good column descriptions, and add examples for the failing type of question. Then the case goes into the test set, scored by comparing result rows.
? {2-3} Design an AI support assistant for an online shop. Where do you start?
! I start with what customers ask and what the bot may do. If order status is the largest group, the first version is a login check, one order tool and a short answer. That gives value without much risk.

Then I add help search with citations over approved pages, and a clear way to a person. A router chooses between the three. Actions such as starting a return go through normal code, which checks the rules, asks the customer to confirm and uses an idempotency key. Refunds need a person at first.

I estimate calls, tokens and cost per solved conversation. Before launch I test routing, facts, access to other people's orders, and invented discounts. I release first as drafts for human agents, then to 5% of chats. I measure repeat contacts, because a customer who gave up also looks solved.
? {1-2} What is different about a voice assistant compared with a chat bot?
! Time and errors. People notice a pause of about a second in a conversation, so every step must stream: speech to text, the model, and text to speech. I start speaking the first sentence while the rest is still being generated.

Two designs exist. A **pipeline** of three models gives me a text transcript that I can check and log. A **speech-to-speech** model is faster and keeps the tone of voice, but it is harder to control.

I also need to detect when the user has finished, and to stop at once when the user interrupts. Names, numbers and addresses are often misheard, so the bot repeats them before it acts. Answers must be short, without lists or links. I test with real accents, background noise and mixed languages, not only with studio recordings.
? {1-2} How would you use embeddings for product recommendations?
! I turn each product into a vector from its text, image or buying history, and store the vectors in a nearest-neighbour index. For "similar items" I search near the current product. For a personal feed I build a user vector, for example from the last products viewed, with recent ones counting more.

This gives a few hundred candidates. A second model then ranks them with price, stock, popularity and the user's behaviour. At the end I apply rules, such as no sold-out items and not ten copies of one style.

Two problems always come up. **New products** have no history, so I use their text and image. **New users** have none either, so I show popular items and learn from the first clicks. I measure recall@k on past purchases offline, and then sales in an A/B test.
? {1-2} A customer asks you to delete all their data. What must your RAG chatbot delete?
! More than the row in the user table. I go through every copy: chat history, uploaded files, the chunks and vectors made from them, cached answers, traces, feedback, evaluation cases, and files at the model provider.

This works only if it was planned. Every record carries the user ID or document ID, one deletion job calls each store, and the job reports what it removed. Traces have an expiry date anyway. Backups expire on a fixed schedule, and I make sure that a restore does not bring deleted data back.

If the text was used to fine-tune a model, deletion is very hard. That is one more reason not to train on personal data. Some records, such as invoices, may have to be kept by law, so I agree on the list with the legal team.
? {0-1} What does responsible AI mean in a project like yours?
! For me it means four concrete things that I can show:

- **Privacy**: I send the model only what it needs, mask personal data in logs, and can delete one user's data.
- **Fairness**: I report test results per language or user group, not only the average.
- **Honesty**: users know that they talk to an AI, see sources, and can reach a person.
- **Control**: risky actions need approval, everything is logged, and there is a switch to turn the feature off.

The effort depends on the harm. A wrong song suggestion needs an undo button. A wrong decision about a loan needs a trained person, an explanation and a way to complain. In the interview I give one real example from my own project, including something that is still not solved.
? {1-2} Explain how an HNSW search finds neighbours, and why it can miss one.
! The vectors are points in a graph. The search starts in a thin upper layer with long links, moves to the closest point, and goes down layer by layer. In the bottom layer it keeps a list of the best points seen and always opens the nearest one that it has not opened yet. It stops when the next candidate is worse than the worst in the list.

It misses a neighbour if the way there leads through a point that looks too far away. A longer list (`ef_search`) keeps such points, so recall rises and the search gets slower. I measure recall by comparing some hundred questions with an exact search.
? {1-2} How do you store a billion vectors without going broke?
! First the size: a billion × 768 × 4 bytes is about 3 TB. So I compress. Product quantization cuts each vector into parts and stores for each part the number of the nearest table entry, for example 96 bytes in total. That is 96 GB plus IDs.

I group the vectors with IVF, so that a search reads only some lists. The codes give a few hundred candidates, and the full vectors from SSD decide the order. I check first whether all billion are needed: old or duplicate content, or a split by customer, often removes most of the problem.
? {1-2} Calculate roughly why BM25 ranks one text above another.
! For each word of the question it multiplies two things: how rare the word is in all documents, and how often it is in this one, with less and less gain for repeats. Long documents get a small penalty.

If "refund" is in half of all texts, it brings about 0.7 points. An error code that is in only one of four brings 1.2, and in a large collection far more. So a short text with the code beats a long text that says "refund" five times. That is exactly what I want for codes, and it is why I keep BM25 beside vectors.
? {1-2} How is an embedding model trained?
! With pairs that belong together, such as question and answer. The model turns both into vectors. In a batch of 64 pairs, each question must pick its own answer among 64. The other 63 are the wrong examples. The loss is the same cross-entropy as in a classifier.

The quality depends on the wrong examples. Random ones are too easy, so teams add hard ones that look similar but are wrong. For my own domain, a few thousand real pairs from search logs can improve recall clearly. After that I must embed all documents again.
? {1-2} A RAG answer contains a wrong number. Give me your procedure.
! I open the trace and go through the data path. Is the right number in the source? Is it readable after parsing? Is it complete in one chunk? Is this version in the index? Was it among the candidates, and was it still in the prompt?

The first "no" is the place. If everything is "yes", it is the model or the instruction. A shortcut: I put the right chunk in by hand. If the answer is then right, the model is innocent.

After the repair, the case goes into the test set. I also add a simple check that numbers in the answer appear in the cited text.
? {2-3} Your RAG service should deliver the first word in 2 seconds. How do you plan that?
! I give each step a budget: login 20 ms, rewrite 350, embedding 40, search 80, reranking 200, rights 60, first token 800, and some milliseconds for the prompt. That is about 1.6 seconds, and the rest is reserve.

Each step gets a time limit and a plan B: without rewrite I search with the original question, without reranker I take the merged order. Only the rights check has no plan B.

Then I measure p95 per step in production. The first savings are usually to skip the rewrite when there is no history, to cache the fixed part of the prompt, and to rerank fewer candidates.
? {2-3} A permission is taken away. How soon does your RAG system notice, and how do you prove it?
! With groups copied into the index, only after the next sync. That can be hours. So I use two checks: the filter in the search, and a question to the source system for the few final documents, just before the prompt. Then the change counts at once for new answers.

I also think about copies: cached answers have the groups in their key and a short life, and old chat messages may still contain the text. The business has to decide about that.

The proof is an automatic test. An account loses a right, asks one minute later for a phrase that exists only in this document, and must get "not found". It runs every hour, not only before a release.
? {2-3} How do you find out whether a bigger model would help your RAG bot?
! I classify the errors first. From 50 wrong answers I count how many had the right text in the prompt. Only those can be repaired by a better model. If that is 6 of 50, the best case is a small gain, and search is the better investment.

I can also test it directly: give both models the **right** chunks by hand on the whole test set. The difference between them is the most the new model can bring. Then I compare that with cost and time per answer.
? {1-2} Your vector search became slow over night, and nobody released anything. What do you check?
! The most frequent reason is memory. The index has grown past the memory of the machine. HNSW reads random places, so each step now waits for the disk. I compare index size with memory and look at disk reads.

Other causes: a large import or rebuild at the same time, many deleted points in the graph, a new filter that lets only few points pass, or a restart that emptied the cache.

Short term: a bigger machine or a stop of the import. Then 16-bit or compressed vectors, a rebuild of the index, and an alert at 80% of memory.
@@sources
- AI Engineering Interview Questions and Answers, GitHub (amitshekhariitbhu) | https://github.com/amitshekhariitbhu/ai-engineering-interview-questions
- LLM Interview Questions, DataCamp | https://www.datacamp.com/blog/llm-interview-questions
- RAG Interview Questions, DataCamp | https://www.datacamp.com/blog/rag-interview-questions
- AI Engineer Interview Questions, DataCamp | https://www.datacamp.com/blog/ai-engineer-interview-questions
- Top RAG Interview Questions and Answers, Hirist | https://www.hirist.com/blog/top-rag-interview-questions-and-answers/
- Machine Learning Interview Questions for Freshers, Masai School | https://www.masaischool.com/blog/machine-learning-interview-questions-freshers/
- Machine Learning Interview Questions and Answers, Simplilearn | https://www.simplilearn.com/machine-learning-interview-questions-and-answers-article
- AI Local LLM Engineer Interview Questions, Future Vocation | https://futurevocation.pages.dev/interview/ai-local-llm-engineer
- pgvector README, GitHub | https://github.com/pgvector/pgvector
- Uber Engineering: QueryGPT, natural language to SQL | https://www.uber.com/blog/query-gpt/
- Uber Engineering: enhanced agentic RAG | https://www.uber.com/blog/enhanced-agentic-rag/
- Anthropic: contextual retrieval | https://www.anthropic.com/news/contextual-retrieval
- Goodwin: EU AI Act transparency obligations | https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force
- pgvector 1.0 README: HNSW, IVFFlat, iterative scans | https://github.com/pgvector/pgvector/blob/master/README.md
- HNSW paper | https://arxiv.org/abs/1603.09320
- Faiss wiki: guidelines to choose an index | https://github.com/facebookresearch/faiss/wiki/Guidelines-to-choose-an-index
- Faiss library paper | https://arxiv.org/abs/2401.08281
- ColBERT paper (late interaction) | https://arxiv.org/abs/2004.12832
- Lost in the middle paper | https://arxiv.org/abs/2307.03172
- Study of legal research tools with RAG | https://arxiv.org/abs/2405.20362
- LinkedIn: RAG with knowledge graphs for customer service | https://arxiv.org/abs/2404.17723
