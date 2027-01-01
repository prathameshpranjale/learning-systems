# LLM Architecture and Scale
> Inside encoder, decoder and encoder-decoder models, how they are trained, and how they serve many users at once.
@@lesson The transformer block, piece by piece
Almost every language model is the same block repeated many times. If you can draw that block, name the shapes and count the numbers in it, most architecture questions become easy.

We use one real model as the example: Llama 3.1 8B. All its sizes come from a public copy of its `config.json`.

## Follow the shapes
Take a prompt of 10 tokens. The vector size (`hidden_size`) is 4,096.

```layers
Output head | 10 × 4,096 becomes 10 × 128,256: one score per word in the vocabulary
Final normalisation | shape stays 10 × 4,096
Blocks 2 to 32 | same structure, different weights, same shape
Block 1 | attention, then feed-forward. Input and output: 10 × 4,096
Embedding table | each token ID picks one row of 4,096 numbers
Token IDs | 10 whole numbers
```

Read it from the bottom up. The shape inside the stack never changes. That is why blocks can be stacked, and why a bigger model is often just wider (more numbers per token) and deeper (more blocks).

## One block
```graph
node Input 0 0
node Norm 1 1 1
node Attention 1 2
node Add 1 0 2
node Norm 2 1 3
node Feed-forward 1 4
node Add 2 0 4
Input -> Add 1: unchanged copy
Input -> Norm 1
Norm 1 -> Attention
Attention -> Add 1: change
Add 1 -> Add 2: unchanged copy
Add 1 -> Norm 2
Norm 2 -> Feed-forward
Feed-forward -> Add 2: change
```

- **Attention** is the only part where tokens exchange information. "It" can collect meaning from "the parcel". For this, each token gets three vectors: a **query** (what it looks for), a **key** (what others compare their query with) and a **value** (what it passes on). The RAG topic shows the calculation in "Attention, positions and the KV cache".
- **Feed-forward** works on each token alone. It widens the vector, applies a non-linear function and narrows it again. Most of the weights are here.
- **Residual connection**: each part computes a *change*, and the change is added to its input. In the picture this is the straight line on the left. In training, the gradients (numbers that say how each weight should change) can flow along it, so deep stacks can be trained.
- **Normalisation** keeps the numbers in a stable range. The original transformer normalised after each addition (*post-norm*). GPT-2, GPT-3 and most current models do it before each part (*pre-norm*), which is easier to train when the stack is deep.

> A short way to say it: attention moves information **between** tokens, and feed-forward processes information **inside** each token.

## Heads split the vector
With 32 heads, each head works with 4,096 ÷ 32 = 128 numbers. Every head builds its own 10 × 10 table of attention weights. The 32 results of 128 numbers are joined back into 4,096, and one more matrix mixes them.

A common mistake is to say that more heads means more parameters. With a fixed vector size the heads only divide the same matrix into more parts.

## Count the parameters by hand
| Part | Calculation | Numbers |
|---|---|---|
| Embedding | 128,256 × 4,096 | 525,336,576 |
| Query matrix | 4,096 × 4,096 | 16,777,216 |
| Key matrix | 4,096 × 1,024 | 4,194,304 |
| Value matrix | 4,096 × 1,024 | 4,194,304 |
| Attention output | 4,096 × 4,096 | 16,777,216 |
| Feed-forward | 3 × 4,096 × 14,336 | 176,160,768 |
| Two norms | 2 × 4,096 | 8,192 |
| **One block** | | **218,112,000** |
| 32 blocks | 32 × 218,112,000 | 6,979,584,000 |
| Final norm | 4,096 | 4,096 |
| Output head | 4,096 × 128,256 | 525,336,576 |
| **Total** | | **8,030,261,248** |

The published weight file contains exactly 8,030,261,248 numbers, so nothing is missing. Keys and values are narrower than queries here because 32 query heads share 8 key and value heads. Lesson 5 explains why. The feed-forward part has three matrices because of its SwiGLU design, also in lesson 5.

Where the weights are:

```bars
Feed-forward: 5637 M
Attention: 1342 M
Embedding and head: 1051 M
```

## The output head
The last vector of each position is multiplied by a 4,096 × 128,256 matrix. The results are the **logits**, one score per vocabulary entry. Some models use the embedding table again here (*tied weights*), which saves parameters. In the config this is `tie_word_embeddings`. Llama 3.1 8B does not tie them, and that alone is 525 million extra numbers.

During generation only the logits of the **last** position are needed. During training all positions are used at once.

## From count to memory
Parameters × bytes per number = weight memory. 8.03 billion × 2 bytes (16-bit) = **16.1 GB**. At 4 bits it is about 4 GB plus some overhead. This covers the weights only. Working memory and the KV cache, the stored keys and values of earlier tokens, come on top.

```real
Where: A small company wants to run an open-weight chat model on its own server for internal documents. Before buying hardware, an engineer reads `config.json`, counts the parameters and turns them into gigabytes for weights and cache.
Problem: The team fine-tunes the model with 40 new special tokens. Loading then fails with a message such as "size mismatch for embed_tokens.weight", because the tokenizer now has more entries than the embedding table has rows.
Fix: Resize the embedding table and the output head together with the tokenizer, and save all three as one version. Add a start-up check that compares the tokenizer length with `vocab_size`, so that a wrong pair stops at deployment and not during a request.
Story: OpenAI's repository for GPT-2 carries a note that its original parameter counts were wrong, in the blog posts and in the paper. The small model had been called 117M and the medium one 345M. Counting by hand from the config, as in this lesson, gives about 124 million for the small model. | https://github.com/openai/gpt-2
```

@@lesson Encoder models: BERT and its family
An encoder model reads a whole text and returns **numbers about it**. It does not write. In production it often does the quiet work: classify, search, sort and filter.

## Both directions at once
In an encoder every token may look at every other token, left and right. Compare the rows with the triangle of a decoder, where the future is hidden:

```cells
The: *The, *bank, *of, *the, *river
bank: *The, *bank, *of, *the, *river
of: *The, *bank, *of, *the, *river
the: *The, *bank, *of, *the, *river
river: *The, *bank, *of, *the, *river
```

While the encoder processes "bank", it already sees "river". So its vector for "bank" means the side of a river, not a bank with money.

## How BERT was trained
**Masked language modelling (MLM)**: choose 15% of the tokens and let the model guess them from both sides. Of the chosen tokens, 80% become `[MASK]`, 10% become a random token and 10% stay unchanged. Only the chosen positions count in the loss.

```cells
Original: my, parcel, arrived, two, days, late
Input: my, parcel, *[MASK], two, days, late
Label: -, -, *arrived, -, -, -
```

The random and unchanged tokens have a purpose. In real use there is no `[MASK]`, so the model must learn good vectors for normal words too. The lesson BERT and GPT side by side follows one hidden word from the input to the loss.

BERT had a second task, **next sentence prediction**: does sentence B really follow sentence A? Several later models dropped it.

## From many vectors to one answer
BERT-base has 12 blocks and vectors of 768 numbers. The input starts with a special `[CLS]` token and `[SEP]` separates parts.

```graph
node Encoder 0 1
node All vectors 1 0
node CLS vector 1 1
node Mean vector 1 2
node NER labels 2 0
node Class 2 1
node Embedding 2 2 store
Encoder -> All vectors
Encoder -> CLS vector
Encoder -> Mean vector: pooling
All vectors -> NER labels: per token
CLS vector -> Class: small layer
Mean vector -> Embedding: search
```

- **Classification** (spam, topic, toxic): put one small linear layer on the `[CLS]` vector. For 3 classes it has only 768 × 3 + 3 = 2,307 weights.
- **NER** (named entity recognition): one label per token, such as person, amount or none.
- **Embedding**: average the token vectors (*mean pooling*) or take one of them. Follow the model card, because a model trained for one method gives poor vectors with the other.

> Trap: raw BERT vectors are not good sentence embeddings. The model must first be trained on pairs of similar texts (*contrastive training*). Use a model made for embeddings.

## Bi-encoder and cross-encoder
```flow
Query > Encoder > Vector > Compare > Similarity
Document > Encoder > Vector (stored earlier) > Compare > Similarity
Query + document > Encoder > One score
```

The first two rows are a **bi-encoder**: documents are encoded once and stored, so searching millions is fast. The last row is a **cross-encoder**, used as a reranker. It reads both texts together and judges better, but it must run once per pair. So use the first to find 100 candidates and the second to order them.

How small can it be? The public reranker `ms-marco-MiniLM-L6-v2` has 6 blocks, vectors of 384 and 22.7 million weights. That is about 91 MB in 32-bit numbers.

## The family
| Model | What changed |
|---|---|
| BERT-base | The original: 12 blocks, about 110 million weights, 512 tokens |
| DistilBERT | 6 blocks, trained to imitate BERT, about 40% smaller |
| RoBERTa | Same design, better training recipe |
| ModernBERT (2024) | New parts such as RoPE, input up to 8,192 tokens |

## When an encoder beats an LLM
A generating model writes an answer token by token. An encoder needs **one pass** for the whole text, runs in large batches and can work on a CPU.

One published example: the FineWeb-Edu data set needed a quality score for 15 trillion tokens of web text. The team let a large LLM label a sample. Then it trained a small BERT-style model on those labels to filter the rest. The ModernBERT authors report 6,000 GPU hours for that filtering. That is about 694,000 tokens per second for each GPU.

This is a pattern worth remembering: **the big model teaches, the small model works**.

Choose an encoder when the output is a label, a score or a vector, the volume is high, and you have or can create a few thousand labelled examples. Choose an LLM when the task changes often, has few examples, or needs written text.

```real
Where: The search box of a job site. An encoder turns each job post into a vector at night, a small cross-encoder orders the best 100 results for each search, and another encoder removes spam posts before anyone sees them.
Problem: Long job posts are ranked badly although the matching requirement is in the text. The model reads 512 tokens, the library cuts off the rest without an error, and the requirement stands near the end.
Fix: Log how many inputs are longer than the limit. Split long posts into parts, score each part and keep the best score, or use an encoder with a longer input. Add test cases where the important sentence comes last.
Story: On 25 October 2019 Google wrote that it was applying BERT models to ranking and featured snippets in Search. It expected better understanding of one in ten US searches in English, especially longer ones where small words such as "for" and "to" change the meaning. | https://blog.google/products/search/search-language-understanding-bert/
```

@@lesson Decoder models: how GPT-style models work
A decoder model has one job: given the tokens so far, give a probability for every possible next token. Chat, code, translation and tool calls are all built on that.

## Training: every position is an exercise
Take one sentence. The label for each position is simply the next token. The input and the labels are the same text, **shifted by one**:

```cells
Position: 1, 2, 3, 4, 5
Input: The, train, leaves, at, nine
Label: *train, *leaves, *at, *nine, *end
```

No human has to label anything, so any text is training data. One pass over 5 tokens gives 5 exercises. BERT learns only from the 15% it hides, while a decoder learns from every token.

The **causal mask** makes this honest. At position 2 the model must not see "leaves", because that is the answer.

```cells
The: *The, hidden, hidden, hidden, hidden
train: *The, *train, hidden, hidden, hidden
leaves: *The, *train, *leaves, hidden, hidden
at: *The, *train, *leaves, *at, hidden
nine: *The, *train, *leaves, *at, *nine
```

## The loss, with numbers
Suppose the model gives the correct next token these probabilities at three positions: 0.60, 0.25 and 0.90. The loss at a position is −ln(probability):

```
-ln(0.60) = 0.511     -ln(0.25) = 1.386     -ln(0.90) = 0.105
average loss = 0.667          perplexity = e^0.667 = 1.95
```

A **perplexity** of 1.95 means the model was about as unsure as if it had to choose between two equally likely tokens. Lower is better. Compare it only between models with the same tokenizer and the same text.

## A classic bug
Many libraries shift the labels inside the model. If your own code shifts them as well, the model learns to predict the token **after** the next one. The loss still goes down, but the output is nonsense. The opposite bug is to shift nowhere. The model then only copies its input, and the loss falls close to zero within minutes. A loss that looks too good is a warning.

## Generation: prefill, then decode
```seq
App -> Model: 1,000 prompt tokens
note: Prefill: all 1,000 at once, cache keys and values
Model --> App: token 1,001
App -> Model: token 1,001 only
note: Decode: one token in, one token out
Model --> App: token 1,002
App -> Model: token 1,002 only
Model --> App: ... until the end token
```

The two phases stress the hardware in different ways:

| | Prefill | Decode |
|---|---|---|
| Tokens per pass | The whole prompt | One per request |
| Limited by | Computing power | Memory speed |
| User feels it as | Wait before the first word | Speed of the text |
| Helped by | Shorter prompt, prefix cache | Batching, smaller numbers, fewer KV heads |

Why is decode limited by memory? For each new token the GPU has to read all the weights once. With 16 GB of weights and a memory speed of 2,000 GB per second, one request can never get more than about 125 tokens per second. But the same read can serve 50 requests at the same time. That is the reason why batching matters so much. The gain has a limit: the weights are shared, but the KV cache is not. Each request also has to read its own cache for every token. The lesson What limits a GPU calculates this.

Training needs no such loop, because all the right tokens are already known. That is called **teacher forcing**. In generation the model lives with its own choices, so one early mistake can lead the rest of the text in a wrong direction.

## Why most chat models are decoders
- **One simple objective** that uses every token of any text.
- **One interface**: every task can be written as "continue this text". You need no new output layer for each task.
- **Examples in the prompt** work without training. The GPT-3 paper showed this *few-shot* ability at a large size.
- **The cache fits well**: in a chat the old turns do not change, so their keys and values can be used again.

The price: a decoder never sees the right-hand context, and it needs one pass for each output token.

## Common questions
**Can a decoder classify or embed?** Yes. For classification, compare the probabilities of the label words after one pass. For embeddings, some models are built from a decoder and use the vector of the **last** token, because only that one has seen everything. Qwen3-Embedding is an example.

**How can a left-to-right model fill a gap in code?** The training text is rearranged as *prefix, suffix, middle*. The model reads both sides first and then writes the middle from left to right. This is **fill-in-the-middle** (FIM).

**Why pad on the left in batched generation?** New tokens are added on the right. With padding on the right, the model would continue after empty tokens.

```real
Where: Code completion in an editor. The cursor is in the middle of a file, a decoder model reads the code around it, and the suggestion has to appear before the developer has typed the next word.
Problem: Suggestions repeat a function that already exists a few lines further down, or open a bracket that is already closed. The prompt contained only the code before the cursor, so the model could not know what follows.
Fix: Use a model trained for fill-in-the-middle and send prefix and suffix with its special tokens in the exact order from the model card. Limit both parts, keep the beginning stable for the cache, and stop at the end of the block.
Story: GitHub wrote in 2023 that Copilot first used only the code before the cursor. After it added fill-in-the-middle, so that the model also sees the code after the cursor, an A/B test showed that developers accepted 10% more of the suggestions, without extra waiting time. | https://github.blog/ai-and-ml/github-copilot/how-github-copilot-is-getting-better-at-understanding-your-code/
```

@@lesson Encoder-decoder models, and how to choose
The first transformer (2017) was built for translation and had both halves. An encoder reads the source completely. A decoder writes the target and looks back at the source for every token.

## The bridge: cross-attention
```graph
node Source text 0 0
node Encoder 1 0
node Memory 2 0 store
node Text so far 0 1
node Masked attn 1 1
node Cross-attn 2 1
node Next token 3 1
Source text -> Encoder
Encoder -> Memory: one pass
Memory -> Cross-attn: keys, values
Text so far -> Masked attn
Masked attn -> Cross-attn: queries
Cross-attn -> Next token
```

A decoder block here has **three** parts instead of two: masked self-attention, cross-attention and a feed-forward network (left out in the picture). In **cross-attention** the queries come from the text being written, and the keys and values come from the encoder output.

Translate "the red car" into French. Each row shows where the decoder looks when it writes that word:

```cells
la: *the, red, car
voiture: the, red, *car
rouge: the, *red, car
```

French puts the colour after the noun, and cross-attention can follow that. In a real model the weights are spread out more than in this picture.

**Which mask goes where?** Encoder self-attention: no causal mask. Decoder self-attention: causal mask. Cross-attention: no causal mask, because the whole source is known. This is a popular interview question.

**What is cached?** Two things. The keys and values of the written text grow with each token. The keys and values for cross-attention are computed once from the source and then stay fixed.

Compare all three model types here:

```viz mask
```

## T5: every task is text in, text out
T5 gives each task a prefix: `translate English to German: ...` or `summarize: ...`. Even a classification answer is written as a word.

Its pre-training hides **spans** of text. Each span is replaced by one marker, and the decoder writes only what is missing:

```cells
Original: The, train, arrived, at, platform, four, ten, minutes, late
Encoder input: The, train, *X, platform, four, *Y, late
Decoder target: *X, arrived, at, *Y, ten, minutes, *Z
```

T5-base has 12 encoder and 12 decoder blocks. We can count it: the shared embedding has 24.7 million weights, the encoder 85.0 million and the decoder 113.3 million, about **223 million** in total. The decoder is larger because every block has a second attention part.

**BART** uses the same shape with another exercise: damage the text (delete, hide or reorder parts) and let the model restore it. It became popular for summaries.

## Whisper: the source can be sound
Whisper turns speech into text. The input is not text at all, and that shows why two halves are useful.

```flow
30 s of audio > Spectrogram > Encoder: 1,500 vectors > Decoder > Text tokens
```

- Audio is cut into windows of 30 seconds. Shorter audio is filled up with silence.
- Special start tokens tell the decoder the language, whether to transcribe or translate, and whether to add times.
- `whisper-large-v3` has 32 encoder and 32 decoder blocks and 1.54 billion weights.
- Long recordings are processed window after window, or in overlapping parts at the same time. The second way is faster and can lose some accuracy at the joints.

Its decoder is a language model, so it has a typical weakness: with silence or noise it may write a fluent sentence that nobody said.

## Decision table
| | Encoder | Decoder | Encoder-decoder |
|---|---|---|---|
| Output | Label, score, vector | Free text | Text closely tied to an input |
| Passes per answer | One | Prefill, then one per token | One encoder pass, then one decoder pass per token |
| Typical size | Tens to hundreds of millions | Billions and more | Hundreds of millions to billions |
| Uses | Search, moderation, NER, reranking | Chat, code, agents, extraction | Translation, speech to text, summaries |
| Changing the task | Train a new output layer | Change the prompt | New prefix or fine-tuning |
| Examples | BERT, ModernBERT | GPT, Llama, Mistral | T5, BART, Whisper |

## Choosing in an interview
```tree
What must come out?
  A label, a score or a vector
    High volume, stable labels | encoder
    Few examples, labels change every week | LLM with a prompt first, encoder later
  Text
    Fixed conversion of one input | encoder-decoder, for example speech
    Open tasks, dialogue, tools | decoder
```

Then say what would change your mind: volume, delay, number of labelled examples and languages. A good system often combines them. A voice assistant may use Whisper to hear, a small encoder to detect the wish, and a decoder to answer.

> "Is translation only for encoder-decoders?" No. Large decoder models translate well too. The encoder-decoder is attractive when you need one fixed conversion in a small, cheap model.

```real
Where: A clinic app that turns the recording of a visit into a written note. A speech model with an encoder and a decoder makes the transcript, and a decoder model turns it into a short summary for the doctor.
Problem: The transcript contains a friendly sentence that nobody said. It appears where the doctor was typing and the room was silent. The summary then repeats it, and nobody notices, because the text reads perfectly.
Fix: Cut out silence with a voice activity detector before transcription. Mark parts with low probability or repeated phrases, link each sentence to its time in the recording, and let a person confirm names, doses and numbers.
Story: Researchers sent 13,140 audio segments to the Whisper API in April and May 2023. About 1% of the transcripts contained invented phrases or sentences, and 38% of those inventions could do harm. The study used recordings of people with and without the speech disorder aphasia. | https://arxiv.org/abs/2402.08021
```

@@lesson Inside a modern decoder
A decoder from 2024 or later still looks like GPT-2 from far away. Six details have changed, and interviewers like all of them.

| Part | GPT-2 (2019) | Typical newer model | Why |
|---|---|---|---|
| Position | Learned vector per position | **RoPE** | Works with relative distance |
| Normalisation | LayerNorm | **RMSNorm** | Less work, as good in practice |
| Feed-forward | Two matrices, GELU | Three matrices, **SwiGLU** | Better quality for the same size |
| KV heads | One per query head | **Shared** (GQA) | Smaller cache |
| Attention range | Everything | Sometimes a **window** | Cheaper long context |
| Feed-forward count | One | Sometimes many **experts** | More knowledge for the same work |

## Position, normalisation, feed-forward
**RoPE** turns each query and key by an angle that grows with the position. When two of them are compared, only the difference between the angles matters, so the score depends on distance. It adds no weights. A model trained on short text can be extended by slowing the rotation and training a little more. In the config that is `rope_scaling`.

**RMSNorm** divides a vector by its root mean square. It does not subtract the mean, as LayerNorm does. Example: [3, 4] has a root mean square of √((9 + 16) ÷ 2) = 3.54, so it becomes [0.85, 1.13], and then a learned scale is applied.

**SwiGLU** sends the input through two matrices, and one result acts as a gate that lets parts of the other through. A third matrix returns to the normal size. That is the "3 ×" in the parameter count.

## Sharing keys and values
Eight query heads, and the KV head that each one uses:

```cells
Query head: Q1, Q2, Q3, Q4, Q5, Q6, Q7, Q8
Multi-head: *KV1, KV2, *KV3, KV4, *KV5, KV6, *KV7, KV8
Grouped: *KV1, *KV1, KV2, KV2, *KV3, *KV3, KV4, KV4
Multi-query: *KV1, *KV1, *KV1, *KV1, *KV1, *KV1, *KV1, *KV1
```

- **Multi-head (MHA)**: each query head has its own keys and values. Best quality, largest cache.
- **Multi-query (MQA)**: all heads share one set. Smallest cache, quality can drop.
- **Grouped-query (GQA)**: a few groups share. This is the usual compromise.

Llama 3.1 8B has 32 query heads and 8 KV heads. Cache per token with 16-bit numbers, calculated for the same model with each design:

```bars
Multi-head (32): 512 KiB
Grouped-query (8), real: 128 KiB
Multi-query (1): 16 KiB
```

## Sliding window
With a window, a token looks back only at the last W tokens in that layer. Information still travels further, because each layer passes it on.

```cells
Window of 3: old, old, old, *t-2, *t-1, *now
```

Mistral 7B used W = 4,096 with 32 layers, so in theory information can travel 4,096 × 32 = 131,072 tokens. The cache stops growing at 4,096 tokens: 0.5 GiB instead of 4 GiB for a text of 32,768 tokens. The risk is that exact details from far back get lost. So other models mix both kinds. Gemma 3 uses 5 local layers with a window of 1,024 tokens for every global one.

## Mixture of experts, with numbers
Mixtral 8x7B has 8 feed-forward networks in each layer, and a router picks 2 for each token. Its size is not 8 × 7 = 56 billion, because attention and embeddings exist only once:

- One expert: 3 × 4,096 × 14,336 = 176.2 million. Eight of them: 1,409.3 million per layer.
- Attention, router and norms: about 42 million per layer.
- 32 layers plus embeddings: **46.7 billion** in total, which matches the published file.
- Active for one token (2 experts): **12.9 billion**.

So you need memory for 46.7 billion and computing for 12.9 billion. In 16 bits that is 93 GB of weights. Serving adds its own problem: popular experts become busy while others wait, so large systems balance experts across GPUs. The lesson Mixture of experts from the inside follows one token through the router.

## Read a config.json
```
"hidden_size": 4096,            vector size d
"num_hidden_layers": 32,        blocks
"num_attention_heads": 32,      query heads
"num_key_value_heads": 8,       KV heads: fewer than 32, so GQA
"intermediate_size": 14336,     feed-forward width
"vocab_size": 128256,
"max_position_embeddings": 131072,
"tie_word_embeddings": false,   separate output head
"torch_dtype": "bfloat16"       2 bytes per number
```

A few lines of Python give both answers:

```python
def model_size(d, layers, heads, kv_heads, ff, vocab, tied=False, bytes_per=2):
    head = d // heads                       # some configs give head_dim instead
    attention = 2 * d * d + 2 * d * kv_heads * head
    block = attention + 3 * d * ff + 2 * d
    params = layers * block + d + vocab * d * (1 if tied else 2)
    kv_per_token = 2 * layers * kv_heads * head * bytes_per
    return params, kv_per_token

print(model_size(4096, 32, 32, 8, 14336, 128256))     # (8030261248, 131072)
print(model_size(8192, 80, 64, 8, 28672, 128256))     # (70553706496, 327680)
```

The second line is Llama 3.1 70B: 70.55 billion weights, or 141 GB in 16 bits, and 320 KiB of cache per token. A full context of 131,072 tokens needs **40 GiB** for a single user. The 8B model needs 16 GiB for the same.

> Trap: the formula fits Llama-style models only. DeepSeek-V3 lists 128 KV heads, but it stores one compressed vector per token (*multi-head latent attention*). The formula would give a cache that is far too large. Read `model_type` first.

## Long context is not free
`max_position_embeddings` says what the model accepts, not how well it uses it. Long input costs prefill time and cache, and facts in the middle may be missed. Test with your own long documents before you promise a number.

```real
Where: A contract tool on the company's own GPUs must read files of 100,000 tokens. The architecture decides if this works: KV heads, layers and window size set the cache per user, long before anybody compares answer quality.
Problem: The team replaces a model with another one of the same size, "also 8B". The server now handles only a quarter of the users and reports that the cache is full. The new model has one KV head per query head.
Fix: Compare `num_key_value_heads`, layers, head size and window before switching, and calculate cache per token. Set a context limit per request that fits the memory, and load test with real document lengths, not with short sample prompts.
Story: Character.AI described in June 2024 how it served more than 20,000 queries per second. Multi-query attention, windows of 1,024 tokens on most layers, one global layer in six, and sharing the cache between layers made its KV cache more than 20 times smaller, without a loss in its quality tests. | https://blog.character.ai/optimizing-ai-inference-at-character-ai-2/
```

@@lesson How a model is made: from raw text to a chat model
You will probably never pre-train a large model. You will choose one, adapt it and explain its behaviour. For that you need to know what each training stage adds.

```graph
node Raw text 0 1 store
node Base model 0 0
node SFT model 1 0
node Chat model 2 0
node Small model 3 0
node Examples 1 1 store
node Preferences 2 1 store
node Its answers 3 1 store
Raw text -> Base model
Base model -> SFT model
SFT model -> Chat model
Chat model --> Small model: teaches
Examples -> SFT model
Preferences -> Chat model
Its answers -> Small model
```

## 1. Pre-training
The model predicts the next token over trillions of tokens. Meta reports 15.6 trillion for Llama 3 405B. Nearly all the computing is spent here, and most knowledge enters here.

Much of the work is data: remove duplicates, broken pages and personal data, filter for quality, balance languages and code, and take out text that also appears in the tests. The result is a **base model** that continues text.

## Scaling laws in plain words
Researchers trained many small models and saw a regular pattern: more parameters, more data and more computing reduce the loss in a **predictable** way, with smaller and smaller gains. So you can train small models and estimate a large one before you pay for it.

The Chinchilla paper (2022) asked how to split a fixed computing budget. Its answer: when the model doubles, the training text should double too. Its own model had 70 billion parameters and 1.4 trillion tokens, about **20 tokens per parameter**. It beat a model four times larger that had seen less text.

But the cheapest model to *train* is not the cheapest to *use*. A model with millions of users is paid for on every request, so teams train a smaller model for much longer. Llama 3 405B saw about 38.5 tokens per parameter, and small models often see many more.

> Trap: scaling laws predict the loss. They do not promise that a certain skill, such as correct dates in your invoices, appears at a certain size.

## 2. Supervised fine-tuning (SFT)
Now the model sees good conversations: request and ideal answer. The training method is the same next-token loss, but it is computed only on the answer. SFT teaches form and behaviour: follow instructions, stop at the end, use the chat format, call tools.

The amount is tiny compared with pre-training. InstructGPT used about 13,000 prompts for this step. People who compared the results preferred its 1.3 billion model over the 175 billion GPT-3. So behaviour can matter more to users than size.

## 3. Preference tuning
For many requests there is no single right answer, but people can say which of two is **better**. The data is a prompt with a chosen and a rejected answer.

Two terms for the table: a **reward model** is a second model that gives each answer a mark. In **reinforcement learning**, the model tries answers and is changed so that answers with high marks become more likely.

| | RLHF | DPO |
|---|---|---|
| Idea | Train a reward model on comparisons, then improve the model with reinforcement learning to get high rewards | Train directly: raise the probability of the chosen answer, lower the rejected one |
| Models in memory | Model, reference, reward model and often a value model | Model and reference |
| Strength | Can score new answers during training | Simple and stable, like normal fine-tuning |
| Weakness | Many parts, can be unstable | Learns only from the pairs it was given |

Both keep the model close to a frozen **reference** copy. Without that, it can find strange texts that score well and please nobody. This is called **reward hacking**. A mild form is an answer that is long and flattering, because the people who compared answers liked that.

## 4. Reasoning training
For mathematics and code, a program can check the result. So no human comparison is needed:

```flow
Problem > Model writes several attempts > Program checks each > Reward correct ones > Update model > Repeat
```

The DeepSeek-R1 paper (2025) used rule-based rewards of this kind: is the final answer right, do the tests pass, is the format correct? The model learned to write longer reasoning and to check itself. The method works where a check exists. It says little about tone, taste or facts that nobody can verify automatically.

## 5. Distillation
A small **student** learns from a large **teacher**. There are two forms:

- **Soft targets**: the student copies the probabilities, not only the winning token. "refund 0.70, return 0.25, invoice 0.05" says more than "refund", because it shows which words are close.
- **Generated answers**: the teacher writes many answers and the student is fine-tuned on them. DeepSeek used 800,000 samples to give smaller open models part of its reasoning ability.

The student is good at what the teacher showed it, and weaker elsewhere. Check the licence of the teacher first.

## 6. LoRA
LoRA is not another stage. It is a cheap way to do steps 2 and 3: the model stays frozen and small added matrices are trained. The tools topic shows the calculation. The point for architecture: one base model can stay in memory while many small adapters, one for each customer, are switched per request.

## Which stage fixes which problem?
| Symptom | Look at |
|---|---|
| Continues the question and does not answer | You use a base model. Take the instruct version |
| Does not know your products | RAG. Fine-tuning is a poor way to add facts |
| Right content, wrong format or tone | Prompt first, then SFT |
| Two correct answers, users prefer one style | Preference tuning |
| Good but too slow or too expensive | Distillation, smaller model, quantization |
| Hardly speaks your language | Another base model, or more pre-training on that language |

```real
Where: A shop has a large model that sorts support messages into 40 classes with good quality. At two million messages a month it is too slow, so the team wants a small model with the same behaviour.
Problem: The student reaches 95% in the test, but fails on messages about a new delivery partner. The teacher labelled only last year's messages, so the student has never seen the new words, and it is still very sure of itself.
Fix: Sample recent traffic every week, let the teacher label what the student is unsure about, and check a part by hand. Keep the large model as a fallback for low-confidence cases, and train the student again on a fixed schedule.
Story: Hugging Face researchers trained DistilBERT to imitate BERT. The paper reports a model that is 40% smaller and 60% faster, and keeps 97% of BERT's score on a set of language tasks. On a phone, without counting tokenization, its question answering ran 71% faster. | https://arxiv.org/abs/1910.01108
```

@@lesson Training at scale: many GPUs, one model
A single GPU cannot train a large model. It does not have the memory, and it would need far too many years. This lesson explains how the work is divided. You need the ideas, not the low-level code.

## Why memory is the first problem
Serving needs 2 bytes per parameter in 16 bits. Training with the Adam optimizer needs about **16**:

```fields
Weights:2, Gradients:2, Main copy (32-bit):4, Momentum:4, Variance:4
```

Adam is the rule that turns gradients into new weights. Momentum and variance are two running averages that it keeps for each weight. The lesson on the training loop shows how it uses them.

For Llama 3.1 8B that is 8.03 billion × 16 = **128 GB**, before storing any intermediate results. The same model needs 16 GB to serve. This factor of eight surprises many candidates.

## Four ways to split
```tree
Too big or too slow for one GPU
  Data parallel | copy the model, split the batch
  Sharded data parallel (ZeRO, FSDP) | split the batch AND the stored states
  Tensor parallel | split each matrix inside a layer
  Pipeline parallel | split the layers into groups
```

**Data parallel.** Every GPU holds the whole model and works on different examples. Then all gradients are averaged, so that the copies stay identical. Simple and fast, but it saves no memory.

```seq
GPU 1 -> GPU 2: gradients from batch part 1
GPU 2 -> GPU 1: gradients from batch part 2
note: Both average them (all-reduce)
note: Same update on both, so the copies stay equal
```

**Sharded data parallel.** Why should 64 GPUs each store the same optimizer numbers? ZeRO divides them. The paper gives an example with 7.5 billion parameters on 64 GPUs, memory per GPU:

```bars
Normal data parallel: 120 GB
1. Split optimizer states: 31.4 GB
2. Also split gradients: 16.6 GB
3. Also split weights: 1.9 GB
```

Step 3 is what PyTorch calls **FSDP**. Before a layer runs, its pieces are collected from all GPUs. Afterwards they are released again. You save memory and pay with network traffic. In current PyTorch the function is `fully_shard`, applied to each block and then to the whole model.

**Tensor parallel.** One matrix is cut into parts, and the GPUs combine results inside every layer. This needs very fast links, so it normally stays within one machine. **Pipeline parallel.** GPU 1 has layers 1 to 16, GPU 2 has 17 to 32. Little traffic, but there are gaps at the start and the end:

```timeline
unit steps
Layers 1-16: 0-1 part 1; 1-2 part 2; 2-3 part 3; 3-4! idle
Layers 17-32: 0-1! idle; 1-2 part 1; 2-3 part 2; 3-4 part 3
```

Small parts (*micro-batches*) make the gaps shorter in relation to the work. Large runs combine these methods. Meta used tensor, pipeline, data and context parallelism together for Llama 3 405B.

| | Saves memory | Network need | Typical place |
|---|---|---|---|
| Data parallel | No | Medium | Small models, many machines |
| FSDP / ZeRO | Yes, a lot | Medium to high | The first choice for most teams |
| Tensor | Yes | Very high | Inside one machine |
| Pipeline | Yes | Low | Between machines |

## Mixed precision
Use 16-bit numbers where they are good enough, and 32 bits for the main copy of the weights and for sensitive sums. **bfloat16** has the same range as a 32-bit number but fewer digits. Classic **float16** has more digits, but its largest value is 65,504. Numbers can overflow and become NaN, and small gradients can become 0. It therefore needs *loss scaling*.

## Other memory tools
- **Gradient accumulation**: add up the gradients of 8 small batches before one update. You get the effect of a large batch, but it takes longer.
- **Activation checkpointing**: store only some intermediate results and calculate the rest again. Less memory, more computing. The name has nothing to do with saved files.

## Failures are normal
Training is synchronous. If one GPU stops, all of them wait. With thousands of GPUs something breaks every day. So a run writes **checkpoints**: weights, optimizer states, step number, random state and position in the data.

How often? Take 8.6 interruptions per day. On average each one loses half an interval:

- Checkpoint every 3 hours: 8.6 × 1.5 h = 12.9 hours lost per day. More than half of the day.
- Checkpoint every 15 minutes: 8.6 × 7.5 min = 65 minutes, about 4.5%.

Restart time and the time for writing come on top. That is why fast storage and automatic restarts matter as much as fast GPUs.

Other faults are quieter. A **slow machine** delays everyone. **Silent data corruption** gives wrong numbers without an error. A **loss spike** may come from bad data, a learning rate that is too high, or overflow. Teams watch loss, size of the gradients, tokens per second and time per step. For a bad spike they go back to a checkpoint and skip that data.

## What a small team needs from this
Fine-tuning 8 billion parameters with LoRA fits on one or two GPUs. For full fine-tuning start with FSDP and bfloat16. Save checkpoints outside the machine and **test the restore** before the long run. That answer is worth more in an interview than the names of ten libraries.

```real
Where: A small team rents eight GPUs over the weekend to fine-tune an open model on its own support data. The run should take 30 hours, and nobody wants to watch it at night.
Problem: The run dies at hour 22 with an out-of-memory error. One batch contained an unusually long example. The last checkpoint was on the local disk of the rented machine, and the provider has already deleted that machine.
Fix: Set a maximum length, and test the longest batch first. Write checkpoints to object storage every 30 minutes, with optimizer state and data position. Restart automatically from the latest complete one, and practise this once before the real run.
Story: Meta counted 466 interruptions in 54 days while it trained Llama 3 405B on up to 16,000 GPUs. Of these, 419 were unexpected, and about 78% of the unexpected ones came from confirmed or suspected hardware faults. Automation handled nearly all of them, and significant manual work was needed only three times. | https://arxiv.org/abs/2407.21783
```

@@lesson Serving at scale: speed, memory and capacity
The tools topic introduced time to first token, continuous batching and prompt caching. Here we look at what a serving engine does with a GPU, and how you calculate the number of GPUs.

## Two speeds, one promise
- **TTFT** (time to first token) = waiting in the queue + prefill.
- **TPOT** (time per output token) = the rhythm after that. Also called inter-token latency.
- Total time = TTFT + (output tokens − 1) × TPOT. With 0.5 s, 25 ms and 500 tokens: 0.5 + 499 × 0.025 = **13.0 s**.

Throughput alone can mislead. A server can produce many tokens per second while every user waits too long. **Goodput** counts only the requests that meet your limits, for example TTFT under 1 s and TPOT under 50 ms for 95% of requests.

Batch size is the main control. A bigger batch gives more tokens per second in total and a slower rhythm for each user.

Requests also end at different times. Compare the two ways to fill a batch:

```viz batch
```

## Memory: pages for the cache
Nobody knows how long an answer will be. If the server reserves the maximum for each request, most of it stays empty. **PagedAttention**, the idea behind vLLM, cuts the cache into small blocks and hands them out when needed, like memory pages in an operating system.

```cells
Reserve maximum: *A, *A, empty, empty, empty, empty, *B, empty
Pages on demand: *A, *A, *B, *C, *C, *D, *D, free
```

If the blocks run out, vLLM **preempts** a request: it drops its cache and computes it again later. The user sees a pause. Frequent preemption means that you accepted too many requests.

## Prefix caching
Blocks of a finished prompt can be kept and used by the next request with the **same beginning**. vLLM identifies a block by a hash of its tokens and of everything before it, and it reuses only full blocks. One changed token at the start changes every block after it. In a system with several customers, add a secret value per customer (`cache_salt` in vLLM). Otherwise response times can reveal that somebody else sent the same text.

## Prefill disturbs decode
A long prompt can block the GPU, and all running answers freeze for a moment. **Chunked prefill** cuts the prompt into pieces and mixes them with the running decodes:

```timeline
unit ms
Whole prefill, user A: 0-100 tokens; 100-500! frozen by B's long prompt; 500-700 tokens
Chunked, user A: 0-700 tokens keep coming, a little slower
Chunked, user B: 100-600 prefill in pieces; 600-700 first
```

A small piece size protects the rhythm. A large one gives a faster first token. In vLLM the setting is `max_num_batched_tokens`, and chunked prefill is on by default where possible (docs, December 2026).

Large systems go further and use **separate GPUs** for prefill and decode. The cache is sent from one to the other:

```graph
node Router 0 0.5
node Prefill GPUs 1 0.5
node KV transfer 2 0.5 queue
node Decode GPUs 3 0.5
Router -> Prefill GPUs: prompt
Prefill GPUs -> KV transfer: cache
KV transfer -> Decode GPUs
```

This lets you tune both speeds separately and protects the slowest cases. It does not make the GPUs faster, and it needs a quick network.

## Speculative decoding
A small draft model guesses several tokens. The large model checks all of them in **one** pass and keeps the correct beginning:

```cells
Draft guesses: The, train, leaves, *from, gate
Large model: The, train, leaves, *at, (not used)
```

Here one pass of the large model gives 4 tokens: three accepted and one corrected. The result follows the same distribution as the large model alone. If each guess is right with 80% and you draft 4 tokens, you get about 3.4 tokens per pass. With 50% it is only 1.9, and the draft costs time as well. It helps most when the GPU is not full. Under high load the extra work can take capacity from others.

## A model that does not fit
- First ask if **quantization** makes it fit on one GPU. Then no splitting is needed.
- If not, use **tensor parallelism** inside one machine. The number of heads must be divisible by the number of GPUs.
- Across machines add **pipeline parallelism**.
- For more traffic, add more **copies** of the whole group. Splitting makes a big model possible, copies give capacity.

## Capacity by hand
The hardware numbers are assumptions. Replace them with your load test.

**Given:** 8B model in 16 bits, GPU with 80 GB, average request 2,000 tokens in and 500 out, peak 100 requests per second.

1. Usable memory: 80 × 0.9 = 72 GB. Minus 16 GB weights and 2 GB working space = **54 GB** for the cache.
2. Cache per request at its end: 2,500 tokens × 131,072 bytes = 0.33 GB.
3. Requests at the same time: 54 ÷ 0.33 = about **164**.
4. Time per request, measured at that load: 13 s.
5. Requests per second for each GPU: 164 ÷ 13 = **12.6** (Little's law).
6. Keep 30% free for bursts and failures: 100 ÷ (12.6 × 0.7) = 11.3, so **12 GPUs**.

Then check that one GPU can compute this: 164 ÷ 0.025 = 6,560 output tokens and about 25,000 input tokens per second. If the load test shows less, computing is the limit and not memory. Use the smaller number.

Check memory **speed** as well. Each decode step reads the weights (16 GB) and the filled cache (up to 54 GB), together 70 GB. A GPU that reads 3.35 TB per second needs at least 21 ms for that. So 25 ms per token is possible, but there is little room. With 50 ms allowed you could relax, with 10 ms you would need smaller batches.

## Scaling and overload
GPU usage is a poor signal, because it is near 100% even with a small batch. Scale on **waiting requests** and **cache usage**. vLLM exports `vllm:num_requests_waiting` and `vllm:kv_cache_usage_perc`. New copies need minutes to start, because many gigabytes must be loaded, so keep some spare and scale early.

When the queue is still too long: shorten the allowed output, move simple requests to a smaller model, and refuse new work with status 429 and `Retry-After` **before** the first token. A quick refusal is better than an answer after two minutes that nobody reads.

```real
Where: A travel app answers questions with its own open-weight model on six GPUs. Every request starts with the same 3,000 tokens of rules and tool descriptions, followed by the user's question.
Problem: Each Monday morning answers stop in the middle for one or two seconds. GPU usage looks the same as always, but the engine log shows many preemptions, and a few users have uploaded very long travel documents.
Fix: Alert on preemptions and cache usage, limit input length, and turn on chunked prefill. Put the fixed rules first so that they are cached, and send requests of the same conversation to the same server.
Story: DeepSeek published its numbers for one day in February 2025. It splits prefill and decode onto different machines. 608 billion input tokens arrived, and 56.3% came from the cache. It used up to 278 machines with 8 GPUs by day, and gave some back to research at night. | https://github.com/deepseek-ai/open-infra-index/blob/main/202502OpenSourceWeek/day_6_one_more_thing_deepseekV3R1_inference_system_overview.md
```

@@lesson Design round: an LLM for one million users
"Design the serving side of a chat assistant for one million daily users." The interviewer wants order: requirements, numbers, design, failures. All input numbers here are assumptions for practice. Say yours aloud as well.

## 1. Requirements
- One million daily users, 10 messages each. Text only, streamed.
- First token within 1 s and at least 20 tokens per second, for 95% of requests.
- Free and paying users, plus companies with their own limits.
- No customer may see or slow down another one.
- Out of scope: training the model.

## 2. Numbers
| Step | Calculation | Result |
|---|---|---|
| Requests per day | 1 million × 10 | 10 million |
| Average | 10 million ÷ 86,400 s | 116 per second |
| Peak | 4 × average | about 463 per second |
| Input at peak | 463 × 1,500 tokens | 0.69 million tokens per second |
| Output at peak | 463 × 300 tokens | 0.14 million tokens per second |

**GPUs for a 70B model.** One copy runs on 4 GPUs with 80 GB each. Weights: 141 GB. Of 320 GB we use 90%, minus the weights and 8 GB working space, so 139 GB remain for the cache. A request with 1,800 tokens needs 1,800 × 320 KiB = 0.59 GB. So about 235 requests fit at once.

Assume the load test shows that computing is the limit: 12 requests per second for each copy within our time limits. With 30% reserve we plan 8.4.

- Everything on the 70B model: 463 ÷ 8.4 = 56 copies = **224 GPUs**.
- 60% of the requests go to an 8B model on single GPUs (assume 10 per second, plan 7): 278 ÷ 7 = 40 GPUs. The other 40%: 185 ÷ 8.4 = 23 copies = 92 GPUs. Together **132 GPUs**, about 41% less.

So the router is the largest saving, and the next question is how we know that a request is easy.

## 3. The design
```graph
node App 0 1 user
node Limits 1 0 store
node Gateway 1 1
node Safety check 1 2
node Fair queue 2 1 queue
node Router 2 0
node 8B group 3 0
node 70B group 3 1
node Other region 3 2
App -> Gateway: message
Gateway -> Limits: tokens left?
Gateway -> Safety check: small encoder
Gateway -> Fair queue
Fair queue -> Router
Router -> 8B group: easy
Router -> 70B group: hard
Router --> Other region: overload
```

- **Gateway**: login, limits, streaming. It keeps no state, so it is easy to copy.
- **Fair queue**: one line per customer, served in turn. With a single line, one company that sends 50,000 requests blocks everyone.
- **Router**: a small classifier plus rules, for example "code or more than 8,000 tokens goes to 70B". It also prefers the server that already has the conversation in its cache.
- **Chat history** is stored in a database, not on the GPU server. Any server can then continue the conversation. It only loses the cache.

Limit customers by **tokens**, not by requests. Reserve input tokens plus the maximum output at the start, and give back what was not used.

## 4. When things break
| Failure | Reaction |
|---|---|
| One GPU server dies | Health check removes it. Requests without a first token are repeated elsewhere. Started answers end with an error event and a "try again" button |
| Traffic doubles | Paying users first, shorter answers, more traffic to the small model, then 429 |
| A whole region fails | Other region takes over. It must have free capacity **before** the failure |
| New model version is worse | 1% of traffic first, compare, then more. Keep the old version loaded |
| A client leaves | Stop the generation at once. Unread tokens cost the same as read ones |

Retries need a limit. If every client repeats a failed request three times, an overloaded system gets up to four times the load.

## 5. What to watch
TTFT and TPOT (median and 95th percentile), queue length, cache usage, preemptions, refused requests, tokens per customer, cache hit rate, and quality from a daily test set. Speed can look perfect while a wrong configuration makes answers worse.

Cost: divide the total by **solved conversations**. The levers in order: route to a small model, shorten the prompt, cache the prefix, limit the output, quantize, and use quiet hours for work that can wait.

## Contrast: an encoder at high volume
Now the follow-up: "Also check every message for abuse, and embed 100 million documents."

**Moderation** at 5,000 messages per second is a different world: short input, one pass, no cache, no streaming, a fixed answer time.

```flow
Message > Exact-match cache > Batch for up to 5 ms > Small encoder > Score > Allow, block or human
```

- Sort by length before batching. A batch with 20, 30 and 500 tokens is filled up to 3 × 500 = 1,500 places, and 63% of them are empty.
- Copies are small and start in seconds, so automatic scaling is easy.
- Decide what happens if the check is down: let public posts wait, and let private drafts pass.

**Embedding 100 million documents** is a batch job, not a service. With 400 tokens each that is 40 billion tokens. If a GPU handles 100,000 tokens per second, this takes 111 GPU hours, or about 14 hours on 8 GPUs. Use a queue, small work packages that can be repeated safely, and store the model version with every vector.

| | LLM | Encoder |
|---|---|---|
| Work per request | Unknown until it ends | Known from the input length |
| Memory limit | KV cache | Hardly any |
| Batching | Continuous | Simple, by length |
| Exact-match cache | Rarely useful | Often useful |
| Hardware | GPUs | CPU or small GPU can be enough |

```real
Where: An online game checks every chat message before other players see it. Messages are short and arrive in huge numbers, and a delay of half a second would destroy the conversation.
Problem: The first version sends each message to a large language model. Answers take a second, the bill grows with every player, and at the weekend peak the provider's rate limit stops the check completely.
Fix: Label a sample with the large model and with people, and train a small encoder on it. Cache frequent messages, batch by length, run many copies, and send only unclear cases to the large model or to a moderator.
Story: Roblox described in May 2020 how BERT-based models handled over a billion requests a day on CPUs, with a median under 20 ms. DistilBERT, no padding and 8-bit weights together made them 30 times faster. In production, a cache of a million entries answered 40% of requests. | https://blog.roblox.com/2020/05/scaled-bert-serve-1-billion-daily-requests-cpus/
```

@@lesson Mock interview: LLM architecture and scale
Cover the answers, speak yours aloud, then compare. Each chain goes one level deeper with every question.

## Chain 1: Inside the block
**"Draw one transformer block and tell me what each part does."**

The input goes through a normalisation and then attention, and the result is added to the input. Then another normalisation, a feed-forward network, and again an addition. Attention lets tokens exchange information. Feed-forward processes each token alone. The additions keep a direct path open, so many blocks can be stacked.

**"Which part has the most parameters?"**

In most models the feed-forward part. In Llama 3.1 8B it has about 176 million weights per block, and attention has about 42 million. The reason is the width: it goes from 4,096 to 14,336 and back, with three matrices.

**"What happens if I remove the residual connections?"**

Each block must then rebuild the whole signal instead of adding a change. In a deep stack the gradients pass through every matrix, and they shrink or grow a lot. Training becomes very hard. I would expect a deep model to learn little or nothing.

**"I double the number of heads and keep the vector size. What changes in parameters and in the KV cache?"**

The parameters stay the same if every query head has its own KV head, because the heads only split the same matrices into smaller parts. The cache also stays the same then, because heads times head size is constant. With grouped heads it depends on whether I double the KV heads too. If I keep the number of KV heads and halve the head size, the cache is halved, and so are the key and value matrices.

*A weak answer sounds like:* "Attention is all you need, it looks at the important words", with no order of the parts, no shapes and no idea where the weights are.

## Chain 2: Encoder or LLM
**"We want to mark abusive comments, two million a day. Which model?"**

The output is a label and the volume is high, so I think of a small encoder with a classification layer. Two million a day is only about 23 per second on average, so one or two small machines may be enough. I would start with a prompt on an LLM to define the labels and create training data.

**"Why not simply keep the LLM?"**

It may be fine at first. But it is slower and costs more for each message. It also depends on a rate limit, and a new version may decide differently. For a fixed task a small model of our own is easier to test and to freeze. If we had 500 comments a day, I would keep the LLM.

**"Your encoder works in English and fails for Hindi written in Latin letters."**

I check how the tokenizer cuts this text. If words fall into many small pieces, the model has probably seen little of it. Then I collect real examples, take a multilingual encoder, let the LLM and people label them, and report the score per language. One average number had hidden this problem.

**"New slang appears every week. How do you keep up?"**

I send low-confidence cases and a random sample to review every day. The random sample matters, because the model can be sure and wrong. I retrain on a schedule, compare with the old version on a fixed test set and on the newest week, and keep a word list for urgent cases.

*A weak answer sounds like:* "I would use the biggest model because it is the most accurate", without asking about volume, languages or who labels the data.

## Chain 3: Memory
**"A 70B model. How much memory do the weights need?"**

About 70.6 billion parameters times 2 bytes is 141 GB in 16 bits, 71 GB in 8 bits and about 35 GB in 4 bits, plus some overhead. So in 16 bits it needs at least two GPUs with 80 GB, and that leaves almost nothing for the cache.

**"We use two such GPUs. It starts, but it dies with ten users."**

160 GB minus 141 GB leaves less than 19 GB, and working space must also fit. The model needs 320 KiB of cache per token. Ten users with 8,000 tokens need about 26 GB. So only about six or seven of them fit at once. I need more GPUs, fewer bits or shorter contexts.

**"You choose 4 bits. What do you check?"**

Quality on our own tasks, compared question by question with the 16-bit version. I look at long inputs, numbers, code and languages other than English, because an average score can hide losses there. I also measure speed. Fewer bits always save memory, but they are not faster on every type of hardware.

**"Now a customer wants 100,000 tokens of context."**

That is 100,000 × 320 KiB, about 33 GB for one request. I would ask what is in those tokens. Often retrieval of the right parts is enough. If they really need it, I give this customer a separate pool with a limit on simultaneous requests, so that the others are not affected. An 8-bit cache would halve the memory, after a quality test.

*A weak answer sounds like:* "70B means 70 GB, so one 80 GB GPU is enough", which mixes up parameters and bytes and forgets the cache.

## Chain 4: Training questions
**"What is the difference between a base model and a chat model?"**

A base model has only learned to continue text. A chat model had more training: examples of good answers, and then comparisons of better and worse answers. Many models also get training with checkable tasks such as mathematics. The architecture is the same, only the weights differ.

**"Explain DPO to a product manager."**

We show the model pairs of answers to the same question, and people have marked the better one. Training makes the better one more likely and the worse one less likely. A frozen copy of the original keeps the model from changing too much. It is simpler than RLHF, because we do not train a second model that gives marks.

**"After your preference tuning the answers are longer, but not better."**

The people who compared answers probably preferred long ones, and the model learned the length. I compare the average length of chosen and rejected answers in the data. Then I add pairs where the short answer wins, balance the lengths, and judge quality separately from length in the evaluation.

**"We have 8 GPUs and want to fine-tune all weights of an 8B model. Does that fit?"**

Training needs about 16 bytes per parameter, so 128 GB for the states plus the intermediate results. One GPU with 80 GB is not enough. With FSDP the states are spread over 8 GPUs, 16 GB each, and that leaves room for the batch. Before that I would test LoRA, because it may be good enough.

*A weak answer sounds like:* "We just train it on our documents", without naming a stage, a data format or a baseline.

## Chain 5: The server is slow
**"Users say our self-hosted assistant is slow. What do you do?"**

First I ask which part is slow: the wait before the first word or the text after it. I look at time to first token, time per output token and queue time, at the median and the 95th percentile. These have different causes, so I do not change anything yet.

**"The first token takes 6 seconds at the 95th percentile. The median is 0.4."**

Then normal requests are fine and some wait. Either they wait in the queue, or they have very long prompts, or they stand behind such prompts. I split the metric into queue time and prefill time, and I group it by prompt length.

**"It is queue time. The GPU shows 99% usage. Do we need more GPUs?"**

Not proven yet. 99% only says that the GPU was busy, even with a small batch. I look at running requests, cache usage and preemptions. If the cache is full, shorter outputs, prefix caching or a quantized model could help at once. If all of that is in order, more copies are the right answer.

**"Prefix caching is on, but the hit rate is 2%."**

Then the beginnings differ. I compare two real prompts token by token. Usual causes are a date, a user name or a random ID near the top, or tool definitions in a changing order. Another cause is the load balancer: with random routing, the next turn lands on a server that does not have the cache. I move the changing parts to the end and route by conversation.

*A weak answer sounds like:* "I would add more GPUs", before asking which of the two times is slow.

## Chain 6: Growing up
**"Your service has 10 requests per second. Marketing expects 200 next month. How many GPUs?"**

I need three numbers: tokens in and out per request, our time limits, and the requests per second that one server handles within these limits. I get the last one from a load test with real prompts. If one GPU handles 10 and I keep 30% free, I plan 200 ÷ 7, so 29 GPUs, plus spare ones for a failure.

**"The budget covers 15."**

Then I reduce the work per request. Send easy requests to a smaller model, shorten the prompt, cache its beginning, limit the output, and move work that is not urgent to the night. I measure each step on quality and capacity. If that is not enough, we need limits for free users, and I say that before the launch, not after it.

**"On launch day you get 400 per second."**

The service must stay useful for some instead of being slow for all. The queue has a maximum length. Paying users come first, answers get shorter, more traffic goes to the small model, and the rest get a clear message and a retry time. Autoscaling also starts, but new servers need minutes, so it cannot save the first moment.

**"Next day everything is fast, but the answers are strange."**

Speed metrics do not see that. I check what changed: a new model version, quantization, the prompt, or a wrong chat template on the new servers. I send the same test questions to old and new servers with temperature 0. If only the new ones fail, I take them out of the group and roll back. Then I add this comparison to the start-up check.

*A weak answer sounds like:* "Kubernetes scales automatically", with no number per server, no limit for the queue and no check of quality.

@@lesson The training loop, step by step, and why each part exists
Training is one short loop that runs hundreds of thousands of times. Only **one** of its steps changes the weights. All the others exist to calculate that change well, or to keep it from doing damage. The lesson How a model is made shows the stages. This lesson opens the machine inside each stage.

```graph
node Batch 0 0 store
node Forward pass 1 0
node Loss 2 0
node Backward pass 3 0
node Clip 3 1
node AdamW 2 1
node Weights 1 1 store
node Schedule 2 2
Batch -> Forward pass: tokens
Forward pass -> Loss: scores
Loss -> Backward pass
Backward pass -> Clip: gradients
Clip -> AdamW
Schedule -> AdamW: step size
AdamW -> Weights: update
Weights -> Forward pass: next round
```

## Before the loop
1. **Tokenise** all text once and store it as long rows of numbers. Reading numbers from disk is quick, so the GPUs do not wait.
2. **Keep some text aside** for evaluation. The model never trains on it.
3. **Start with small random weights.** Random, because identical neurons would get identical gradients and stay identical forever. Small, because the first predictions should be nearly even. That gives a free test: the first loss must be close to ln(vocabulary size). For 128,256 tokens this is 11.8. A first loss of 30 means a bug, not bad luck.

## Step 1: the batch and the shifted targets
Take random windows from the text. Each window is cut once as input and once more, one token later, as target:

```cells
Text: the, parcel, is, late, again
Input: the, parcel, is, late
Target: *parcel, *is, *late, *again
```

- Why **random** windows? Neighbouring texts are alike. A batch of 32 pieces from one book would push the weights towards that book.
- Why a **batch** and not one text? One text gives a noisy direction. The average over many gives a steadier one, and the GPU is busy with one big calculation. Why not all the text? Then one update would take months.
- Several short documents are often **packed** into one window, so that no place is empty. The attention mask then also has to stop tokens from looking into the previous document. Llama 3 did this.
- Positions that must not count, such as padding or the user's question in fine-tuning, get a label that the loss ignores. In PyTorch this is −100.

## Step 2: forward pass and loss
The model gives one score (logit) per word of the vocabulary at every position. Follow one position with a vocabulary of four words. The scores are 2, 1, 0 and −1, and the right word is the **second**:

| | word 1 | **word 2 (right)** | word 3 | word 4 |
|---|---|---|---|---|
| Score | 2 | 1 | 0 | −1 |
| Probability (softmax) | 0.644 | **0.237** | 0.087 | 0.032 |
| Gradient of the score | 0.644 | **−0.763** | 0.087 | 0.032 |

The loss is −ln(0.237) = **1.44**. Why the logarithm? A right word with probability 0.01 costs 4.6, one with 0.9 costs 0.1. Being sure and wrong is punished most.

## Step 3: backward pass
Look at the last row. For **softmax with this loss the gradient is simply "probability minus truth"**: 0.237 − 1 = −0.763 for the right word, and the probability itself for the others. A negative gradient means "this score should go up". The four numbers add up to 0, because more for one word means less for the others.

**Backpropagation** carries this error back through the layers with the chain rule. Each layer answers two questions: how should my weights change, and what error do I pass to the layer before me? For a matrix the first answer is *input × error*. That is why the forward pass has to **store the inputs of every layer**, and why training needs so much more memory than inference.

A residual connection is an addition, and an addition passes the error on unchanged to both branches. So the first layer still gets a clear signal through 80 blocks.

## Step 4: gradient clipping
Put all gradients together into one long vector and measure its length. If it is longer than a limit, often 1.0, shrink the whole vector. With gradients 3 and 4 the length is √(9 + 16) = 5, so they become 0.6 and 0.8. The **direction stays the same**, only the step is shorter. One damaged document can produce a huge gradient. Without clipping, that single batch can ruin days of work.

## Step 5: AdamW, the only step that changes weights
Plain gradient descent uses one step size for all weights. But some weights get tiny gradients and others large ones. **Adam** keeps two running values for each weight:

- **m**, the average of recent gradients. It smooths the noise of single batches.
- **v**, the average of recent *squared* gradients. It measures how large they normally are.

The step is learning rate × m ÷ √v. One weight by hand, first update, learning rate 0.001, weight 0.5, gradient 0.2:

1. m = 0.1 × 0.2 = 0.02 and v = 0.001 × 0.2² = 0.00004.
2. Both started at 0 and are too small, so they are corrected: 0.02 ÷ 0.1 = 0.2 and 0.00004 ÷ 0.001 = 0.04.
3. Step: 0.2 ÷ √0.04 = 1. So the weight moves by 0.001 × 1.
4. **Weight decay** (the W) pulls it a little to zero: 0.001 × 0.1 × 0.5 = 0.00005. New weight: 0.5 − 0.001 − 0.00005 = **0.49895**.

Repeat it with a gradient of 0.002: the first step is again 0.001. Adam cares about direction and consistency, not about the raw size. The price is memory: two extra numbers for each weight.

## Step 6: the learning rate schedule
- **Warm-up**: start near 0 and rise. At the start the weights are random and m and v know nothing yet, so large steps are dangerous.
- **Peak**, then a **slow fall**, often a cosine curve. Big steps find the region, small steps settle in it.

```flow
0 > 8,000 steps up > peak 0.00008 > cosine fall > 0.0000008 after 1.2 million steps
```

Those are the published values for Llama 3 405B. They are an example and not a rule. Smaller models usually take a higher rate.

Then the gradients are set to zero and the loop starts again. m and v are **kept**.

## Around the loop: evaluation and checkpoints
**Evaluation** runs the forward pass on the text kept aside. No backward pass, no update, dropout off. If training loss falls while evaluation loss rises, the model is memorising.

**A checkpoint** needs more than weights: m and v, step number, state of the random generator, and position in the data. If you restore only the weights, m and v start at zero in the middle of the run, and the data starts again from the beginning. The loss jumps, and the model sees the same text twice.

Write it to a new name, force it to disk (`fsync`), and rename it at the end, so that a crash while writing cannot destroy the last good copy. The topic Storage Engines explains why this works.

## The whole loop in code
This program uses only NumPy. The model is tiny: it predicts the next letter from the current one, so attention is left out. **Every other part of the loop is real.**

```python
import numpy as np
rng = np.random.default_rng(0)
text = "the cat sat on the mat. the dog sat on the log. " * 40
chars = sorted(set(text)); ids = np.array([chars.index(c) for c in text])
train, val = ids[:1600], ids[1600:]
V, D, T, B, STEPS = len(chars), 16, 16, 8, 400
W = {"emb": rng.normal(0, .02, (V, D)), "head": rng.normal(0, .02, (D, V))}
m = {k: np.zeros_like(w) for k, w in W.items()}
v = {k: np.zeros_like(w) for k, w in W.items()}

def batch(data):                                   # 1. random windows
    start = rng.integers(0, len(data) - T - 1, B)
    x = np.stack([data[s:s + T] for s in start])
    y = np.stack([data[s + 1:s + T + 1] for s in start])   # targets = input shifted by one
    return x.ravel(), y.ravel()

def loss_and_grads(x, y):
    h = W["emb"][x]                                # 2. forward pass
    logits = h @ W["head"]
    p = np.exp(logits - logits.max(1, keepdims=True)); p /= p.sum(1, keepdims=True)
    n = len(y); loss = -np.log(p[np.arange(n), y]).mean()
    p[np.arange(n), y] -= 1; d = p / n             # 3. backward: probability minus truth
    g = {"head": h.T @ d, "emb": np.zeros_like(W["emb"])}
    np.add.at(g["emb"], x, d @ W["head"].T)
    return loss, g

def lr_at(t, peak=.03, warm=40):                   # 6. warm-up, then cosine to 10%
    if t <= warm: return peak * t / warm
    q = (t - warm) / (STEPS - warm)
    return peak * (.1 + .9 * .5 * (1 + np.cos(np.pi * q)))

print("ln(V) =", round(np.log(V), 2))
for t in range(1, STEPS + 1):
    loss, g = loss_and_grads(*batch(train))
    norm = np.sqrt(sum((a * a).sum() for a in g.values()))   # 4. clip the length to 1
    scale = min(1, 1 / (norm + 1e-6))
    for k in W:                                    # 5. AdamW changes the weights
        gk = g[k] * scale
        m[k] = .9 * m[k] + .1 * gk
        v[k] = .999 * v[k] + .001 * gk * gk
        step = (m[k] / (1 - .9 ** t)) / (np.sqrt(v[k] / (1 - .999 ** t)) + 1e-8)
        W[k] -= lr_at(t) * (step + .01 * W[k])
    if t in (1, 40, 100, 400):                     # evaluate: no update here
        print(t, "train", round(loss, 2), "val", round(loss_and_grads(val[:-1], val[1:])[0], 2))
```

```
ln(V) = 2.64
1 train 2.64 val 2.64
40 train 0.79 val 0.74
100 train 0.69 val 0.71
400 train 0.72 val 0.7
```

The first loss equals ln(14) = 2.64, as promised. The best possible value for a model that sees only one letter is 0.70 on this text, and the loop reaches it. After "t" the next letter may be "h", a space or a full stop, and one letter of memory cannot decide. **Attention is what breaks this limit**, because it lets the model look further back.

## What happens if a part is missing?
Results of a toy transformer with 880 weights, 600 updates and five random starts. Its task has a best possible loss of 0.44, and 1.95 is blind guessing:

| Change | Loss | What it shows |
|---|---|---|
| Nothing | 0.45 to 0.49 | The normal model |
| No attention | 0.72 | It knows only the current word |
| No causal mask | 0.07 to 0.12 | Too good: it reads the answer. With the future hidden: 2.18 to 4.45 |
| No feed-forward | 0.51 to 0.58 | It collects information but processes it poorly |
| Learning rate 15 times higher | 0.63 to 0.71 | It jumps over the good places |
| Learning rate 40 times lower | 1.05 to 1.18 | It has not arrived yet |
| No clipping | 0.45 to 0.49 | No difference here: the data is clean and the run is short |

The last row is honest and useful. Clipping is an insurance. You see its value only when something goes wrong.

## Reading the loss curve
| You see | Likely cause | First check |
|---|---|---|
| First loss far above ln(vocabulary) | Wrong start values or labels | Print one batch as text, input and target |
| Loss near zero within minutes | Labels not shifted, or no causal mask | Hide the future and measure again |
| Loss becomes NaN | Overflow in float16, learning rate too high | Largest gradient length before it happened |
| One spike, then recovery | A bad batch | Log which documents were in it |
| Flat from the start | Weights frozen, learning rate 0, gradients never applied | Can it memorise ten examples? |
| Training falls, evaluation rises | Memorising | More data, fewer rounds |

> The best first test for any training code: let the model learn **ten examples by heart**. If it cannot, the loop has a bug, and more GPUs will not help.

```real
Where: A bank fine-tunes an 8B model on 20,000 answered emails. The GPU has room for 4 emails at a time, but the team wants the steadier direction of 32, so it adds up the gradients of 8 small batches before each update.
Problem: The results are worse than in a test with one large batch, although the mathematics should be the same. One small batch had 100 answer tokens with loss 2.0, another had 10 tokens with loss 4.0. The code averaged the two averages and got 3.0. The right value is (200 + 40) ÷ 110 = 2.18, so each token of the short email counted ten times as much as a token of the long one.
Fix: Add up the loss of all tokens and divide once by the number of all counted tokens in the 8 batches. Test it: one batch of 32 and 8 batches of 4 must give the same gradient, apart from rounding.
Problem: After a restart, the loss jumps and needs hours to come back. The checkpoint held only the weights, so Adam's two averages and the data position were lost.
Fix: Save the optimizer, schedule, random state and data position too. Test it before the long run: train 100 steps, then train 50, restore and train 50 more. Both must end at the same loss.
Story: In October 2024 Hugging Face described exactly this averaging fault in the default loss of its Transformers library, one day after Unsloth had shared it. The loss had to be divided by the number of non-padding tokens over all accumulated batches. | https://huggingface.co/blog/gradient_accumulation
```

@@lesson BERT and GPT side by side: from the hidden word to the loss
Both models are stacks of the same block. They differ in **what a token may see** and **what the model must guess**. Everything else, from their uses to their caches, follows from those two choices.

## The input of BERT: three vectors added together
BERT-base (uncased) cuts text with WordPiece (30,522 entries). Rare words become pieces, and `##` marks a piece that continues a word. Each token then gets the **sum** of three learned vectors of 768 numbers:

```cells
Token: [CLS], the, driver, was, late, [SEP], he, apologi, ##sed, [SEP]
Segment: A, A, A, A, A, A, B, B, B, B
Position: 0, 1, 2, 3, 4, 5, 6, 7, 8, 9
```

- **Token vector**: what is this piece?
- **Segment vector**: first or second text? Only two exist. They matter for tasks with pairs, such as question and paragraph.
- **Position vector**: where is it? There are exactly 512, so BERT cannot read position 513 at all. That is where the famous limit comes from.

`[CLS]` has no meaning of its own. It is an empty seat whose vector can collect a summary of the text.

## Predicting one hidden word, step by step
The training text is "the car hit the truck", and "hit" was chosen:

```flow
the car [MASK] the truck > 12 blocks, both directions > vector at [MASK] > MLM head > 30,522 scores > Softmax > Loss
```

1. The hidden word is replaced **before** the model sees anything. It enters as the vector of `[MASK]`.
2. In every block, the masked position compares its query with the keys of **all** tokens. It can collect "car" from the left and "truck" from the right.
3. After 12 blocks its vector no longer means "mask". It means "something a car can do to a truck".
4. The **MLM head** processes this vector once more (a 768 × 768 matrix, GELU, normalisation). Then it is compared with the embedding of each of the 30,522 words by a dot product. The same table as at the input is used again (tied weights).
5. Softmax gives probabilities, for example hit 0.42, followed 0.17, passed 0.11. The loss is −ln(0.42) = **0.87**.

Only chosen positions produce a loss. In a text of 512 tokens that is about 77 positions. The others help by providing context, but they are not tested.

**Why 80, 10, 10?** Of 100 chosen tokens, 80 become `[MASK]`, 10 a random word and 10 stay as they are. If all of them were `[MASK]`, the model could learn: "work hard at `[MASK]`, and be lazy at normal words". But in real use there is no `[MASK]`. Because any normal word may be a replaced one, the model must check every position.

## The same sentence in GPT
```cells
BERT sees: the, car, [MASK], the, truck
BERT is asked: -, -, *hit, -, -
GPT sees at step 2: the, car, hidden, hidden, hidden
GPT is asked: *car, *hit, *the, *truck, *end
```

GPT guesses "hit" from "the car" alone. That is harder, and its probability will be lower. In return it gets a task at **every** position and learns to write.

| | BERT (encoder) | GPT (decoder) |
|---|---|---|
| Mask | None, both directions | Causal: only the left side |
| Task | Hidden words, about 15% of the tokens | Next token, all tokens |
| Position of normalisation | After the addition (BERT) | Before each part (GPT-2 and later) |
| Output that you use | Vectors | Next-token probabilities, again and again |
| Calls for an answer | One pass | One pass per token |
| KV cache | No use | Essential |
| New task | New small layer, some labelled data | New prompt |
| Loses | The ability to write | The right-hand context |

**Why can BERT not simply write?** You can put `[MASK]` at the end and ask for the word. Then you add another `[MASK]`, and so on. But it was never trained on text that stops in the middle, so the result is poor. And every new word changes the vectors of **all** earlier tokens, because they look to the right too. Nothing can be cached, and each word costs a full pass.

## From pre-training to a real task
The MLM head is thrown away. A new small layer takes its place, and the training loop of the last lesson runs again with a small learning rate, typically around 0.00002:

```graph
node BERT 0 1
node MLM head 1 0 bad
node Class layer 1 1
node Tag layer 1 2
node Spam or not 2 1
node Person, amount 2 2
BERT --> MLM head: removed
BERT -> Class layer: [CLS] vector
BERT -> Tag layer: each token
Class layer -> Spam or not
Tag layer -> Person, amount
```

Why a rate so small? The pre-trained weights are good. Large steps would destroy in one hour what the pre-training learned.

## Count BERT-base exactly
- Embeddings: (30,522 + 512 + 2) × 768 plus one normalisation of 1,536 = 23,837,184.
- One block: attention 2,362,368, feed-forward 4,722,432, two normalisations 3,072. Together 7,087,872.
- 12 blocks: 85,054,464. Pooler, a 768 × 768 layer on `[CLS]`: 590,592.
- Total: **109,482,240**, the "110 million" of the paper.

## What goes wrong in production
- **Silent cutting at 512 tokens.** The library may drop the rest with only a warning. Count how many inputs are longer.
- **Cased and uncased models.** An uncased model cannot tell "US" from "us". For names, take a cased one.
- **Labels in another order.** The serving code maps class 0 to "spam", training mapped it to "fine". Store the label list inside the model's config.
- **Domain words.** Medical or legal text falls into many pieces. Continue the masked training on your own unlabelled text first, and then train the task.

> Interview sentence: "BERT asks which word is missing here, GPT asks which word comes next. The first gives vectors for understanding, the second gives a writer."

```real
Where: An insurance company sorts 300,000 incoming letters a month into 25 departments. The letters were scanned, and only 2,000 of them have a label.
Problem: The fine-tuned BERT reaches 71%. Insurance terms are cut into four or five pieces, and the model has hardly ever seen them together.
Fix: Use the 300,000 unlabelled letters first: hide 15% of the tokens and train the MLM task on them for a few hours. Then train the 25 classes on the labelled 2,000. Compare both versions on the same test letters, so that the extra step has to prove its value.
Problem: In production, "cancellation" letters go to the wrong team, although the test was fine. Long letters state their purpose in the last paragraph, after token 512.
Fix: Log the share of cut letters. Classify the first and the last part separately and take the more certain result, or use an encoder that reads longer input, such as ModernBERT with 8,192 tokens.
```

@@lesson Mixture of experts from the inside: routing, active and total parameters
A normal (**dense**) model uses all its weights for every token. A **mixture of experts** (MoE) stores many feed-forward networks and uses only a few per token. It gets the knowledge of a large model for the computing time of a small one. The price is memory, and a new problem: balance.

## One token through the router
Only the feed-forward part is replaced. Attention and normalisation stay as they are. The **router** (also gate) is one small matrix that gives each expert a score. Take 4 experts, of which the top 2 are used:

```graph
node Token vector 0 1
node Router 1 1
node Expert 1 2 0
node Expert 2 2 1 bad
node Expert 3 2 2
node Weighted sum 3 1
Token vector -> Router
Router -> Expert 1: 0.73
Router -> Expert 3: 0.27
Expert 1 -> Weighted sum
Expert 3 -> Weighted sum
```

1. **Score**: token vector × router matrix gives 2.0, 0.5, 1.0 and −1.0.
2. **Choose** the two highest: experts 1 and 3. Experts 2 and 4 do **no work at all** for this token.
3. **Weights**: softmax over the two chosen scores only, as in Mixtral. DeepSeek-V3 uses a sigmoid per score and then divides by the sum. e² = 7.39 and e¹ = 2.72, so 0.731 and 0.269.
4. **Compute** both experts. Suppose expert 1 returns [4, 0] and expert 3 returns [0, 2].
5. **Mix**: 0.731 × [4, 0] + 0.269 × [0, 2] = **[2.92, 0.54]**. This goes on to the residual addition as usual.

The next token chooses again, and so does every layer. So "the expert for mathematics" is mostly a myth. The choice often follows word types, punctuation or language more than school subjects.

In code, the central lines are short:

```python
import numpy as np

def moe(x, router, experts, k=2):              # x: tokens × d
    scores = x @ router                        # tokens × number of experts
    top = np.argsort(-scores, axis=1)[:, :k]
    out = np.zeros_like(x)
    for t, chosen in enumerate(top):
        w = np.exp(scores[t, chosen] - scores[t, chosen].max()); w /= w.sum()
        out[t] = sum(wi * experts[e](x[t]) for wi, e in zip(w, chosen))
    return out, top

router = np.array([[2.0, 0.5, 1.0, -1.0], [0, 0, 0, 0]])
experts = [lambda v: np.array([4.0, 0]), lambda v: v, lambda v: np.array([0, 2.0]), lambda v: v]
out, top = moe(np.array([[1.0, 0.0]]), router, experts)
print(out.round(2), top)                       # [[2.92 0.54]] [[0 2]]
```

A real server does not loop over tokens. It **sorts the tokens by expert**, runs each expert once on its group, and puts the results back in order.

## Active and total parameters
**Total** = everything stored. **Active** = what one token uses:

```
active = shared parts (attention, norms, embeddings) + k × size of one expert × number of MoE layers
```

DeepSeek-V3 by hand. The vector size is 7,168 and an expert is 2,048 wide. Each of its 58 MoE layers has 256 experts that the router can choose from, and 1 **shared** expert that always works. The router picks 8:

- One expert: 3 × 7,168 × 2,048 = 44.0 million weights.
- Stored: 257 × 44.0 million × 58 layers = **656 billion**, nearly all of the 671 billion in total.
- Used: 9 × 44.0 million × 58 = **23 billion** of the 37 billion active. The rest is attention, embeddings and three dense layers.

| Model | Total | Active per token | Active share |
|---|---|---|---|
| Llama 3.1 8B (dense) | 8.0 billion | 8.0 billion | 100% |
| Mixtral 8x7B | 46.7 billion | 12.9 billion | 28% |
| Qwen3-30B-A3B | 30.5 billion | 3.3 billion | 11% |
| DeepSeek-V3 | 671 billion | 37 billion | 6% |

"A3B" in a model name means 3 billion active. What each number decides:

| Question | Total | Active |
|---|---|---|
| Does it fit in memory? | **Yes, this one** | No |
| How much computing per token? | No | **Yes, this one** |
| How fast for one user? | No | Mostly this one |
| How good? | Between a dense model of the active size and one of the total size. Test it | |

## Why "it reads only the active weights" is half true
For one user it holds. With a batch, the tokens choose different experts. Suppose 8 experts, 2 per token, and random choices. The chance that a certain expert is **not** used by a token is 6 ÷ 8 = 0.75. For 16 tokens it is 0.75¹⁶ = 1%. So with a normal batch **every** expert is read in every step. MoE saves computing for everyone, but the saving in memory reading shrinks as the batch grows.

It also changes the batch itself. With 256 experts, a batch of 64 tokens gives each expert 64 × 8 ÷ 256 = 2 tokens on average. Such tiny groups use a GPU badly. So MoE models want **large** batches and many users.

## Balance in training
Nothing forces the router to be fair. An expert that is a little better at the start gets more tokens, learns more, and gets even more. In the end a few experts do everything (*collapse*). Three remedies:

- **Extra loss** (*auxiliary loss*) that punishes uneven use. Simple, but it pulls against the real goal.
- **Capacity limit**: an expert takes at most so many tokens per batch. Others are dropped or sent elsewhere.
- **Bias per expert**, used by DeepSeek-V3. If an expert was overloaded in the last step, its bias falls a little, otherwise it rises. The bias counts only when **choosing**. The mixing weights still use the true scores, so quality suffers less.

## Balance in serving
Large MoE models spread the experts over many GPUs (*expert parallelism*). Each token travels to the GPUs of its experts and back, in every layer. All wait for the slowest:

```timeline
unit ms
GPU 1, popular expert: 0-9! busy with 900 tokens
GPU 2: 0-4 400 tokens; 4-9! waits
GPU 3: 0-3 300 tokens; 3-9! waits
```

The step takes 9 ms, although the average load needs about 5. The remedy is known from databases with hot keys: **copy the popular expert** to a second GPU and split its tokens.

## When to choose which
- **MoE**: many users, large servers, quality matters, memory is available.
- **Dense**: one small GPU, few users, a narrow task, or fine-tuning with little experience. A dense 8B in 4 bits needs 4 GB. Qwen3-30B-A3B needs about 15 GB for the same number of bits, although it computes less per token.
- **MoE on a PC**: keep attention on the GPU and the experts in normal memory. That works acceptably with few active parameters, because the slower memory has to deliver only the active part.

```real
Where: A team serves an MoE model on eight GPUs for a programming assistant. Every GPU holds one eighth of the experts.
Problem: Average usage of the GPUs is 55%, but the time per token is as bad as at full load. One GPU is always at 100%. It holds two experts that are chosen very often for code.
Fix: Log the number of tokens per expert and compare the busiest GPU with the average. Copy the popular experts to other GPUs, and repeat the measurement when the traffic changes, for example after a new customer starts.
Problem: A cheaper plan with a single 24 GB card fails. The buyer had read "3 billion active parameters" and expected 6 GB in 16 bits, but all 30.5 billion have to be loaded, 61 GB.
Fix: Ask for total **and** active parameters before buying. Use 4 bits (about 15 GB plus cache), or a dense model of the size that fits.
Story: The DeepSeek-V3 report describes this copying. For prefill it adds 32 redundant copies of heavily loaded experts, so that each GPU hosts one extra, and it renews the choice from observed load, for example every ten minutes. | https://arxiv.org/abs/2412.19437
```

@@lesson The KV cache life cycle: allocate, hit, miss, evict
The lesson Attention, positions and the KV cache in the RAG topic explains why old keys and values can be reused. The lesson Caches in LLM systems compares it with other caches. Here we watch what a server such as vLLM really does with this memory, block by block.

## What lies in memory
For each token, each layer stores one key and one value per KV head. Our 8B model needs 128 KiB per token. The server does not reserve a long strip per request. It cuts the whole cache space into equal **blocks**, for example for 16 tokens:

- One block: 16 × 128 KiB = 2 MiB.
- 54 GB of cache space: **25,749 blocks**.
- A request with 2,500 tokens: 2,500 ÷ 16 = 156.25, so 157 blocks. Only the last one is partly empty.

A **block table** per request translates "my block 3" into "place 8,114 in the GPU". It is the same idea as virtual memory, and the CPU Caches topic explains that original.

## The four events
The example uses blocks of 4 tokens and a GPU with room for 6 blocks. Letters stand for tokens.

**1. Miss.** Request A arrives with 10 tokens `abcd efgh ij`. Nothing is stored yet. All 10 are computed. Two **full** blocks get a hash and can be found later. The third is only partly filled and stays private.

**2. Hit.** Request B has `abcd efgh kl`. The server computes the hash of the first block, finds it, then the second. Both are reused, and only `kl` is computed:

```cells
GPU blocks: *abcd (A and B), *efgh (A and B), ij.. (A), kl.. (B), free, free
```

Each block has a counter of its users (*reference count*). `abcd` now has 2.

**3. Finish.** A ends. Counters go down by one. Its private block goes to the end of the **free list**. `abcd` and `efgh` are still used by B. When B ends too, their counters are 0, but the content is **not deleted**. The blocks join the free list too: free if needed, still findable.

**4. Eviction.** Request C needs 5 new blocks and takes them from the front of the list:

```cells
Free list, front first: *free, *free, *ij.., *kl.., *efgh, abcd
```

`efgh` loses its place and its hash, so the next request that starts with `abcd efgh` hits only the first block. `abcd` has survived. That is no accident. When a request ends, its **last** block enters the list first and is thrown away first. The end of a prompt is private, the beginning is shared by many.

## How the hash makes it safe
```
hash(block 1) = H(start,          tokens of block 1, extra)
hash(block 2) = H(hash(block 1),  tokens of block 2, extra)
```

Because the previous hash is included, equal hashes mean equal **everything before**, too. The words "is late" have different keys and values after "the train" than after "my reply", so the same tokens at another place must not match. "Extra" holds things that also change the result: the LoRA adapter, an image, a secret salt per customer.

vLLM has used SHA-256 by default since version 0.11. Faster, simpler hashes exist as an option. With those, two different texts could in rare cases get the same value, and one customer would get an answer based on the text of another.

> Even if the **whole** prompt is a hit, at least the last token must be computed again. The cache holds keys and values, but not the scores for the next word.

## The gain, calculated
All requests share 1,500 tokens of instructions. That is 93 full blocks (1,488 tokens). The other 12 tokens miss, because their block also holds private text.

| | Without sharing | With sharing |
|---|---|---|
| Blocks per request | 157 | 64 own, 93 shared by all |
| Requests at the same time | 25,749 ÷ 157 = 164 | (25,749 − 93) ÷ 64 = **400** |
| Prefill per request (2,000 tokens) | 2,000 | 512 |

So a shared prefix gives not only a faster first token but also more users. Whether the GPU can compute for 400 users is another question. The next lesson answers it.

## When the memory is full
Answers grow. All requests may fit now and not in ten seconds. If a running request needs a block and none is free, the server has to **preempt** somebody, usually the newest:

| Way | What happens | Cost for 8,000 tokens (1.05 GB) |
|---|---|---|
| Recompute | Throw the blocks away, run prefill again later | 0.8 s of GPU work at 10,000 tokens per second |
| Swap | Copy blocks to normal memory and back | About 20 ms each way at 50 GB per second, plus space and code |

The speeds are assumptions for the example. The swap looks better on paper, yet vLLM recomputes by default (docs, December 2026) and says this costs less in its design. A part of the blocks may still be findable as a prefix, so that not everything is computed again.

How you notice it: the counter `vllm:num_preemptions` rises (Prometheus shows it with the ending `_total`), `vllm:kv_cache_usage_perc` is close to 1, and single answers freeze for a second or more. How you fix it: allow fewer simultaneous requests, limit the output length, or add memory. If preemption is frequent, the same work is done twice, so the server gets **slower the more you give it**.

## More levels, as in a computer
```layers
GPU memory | fastest, tens of GB. Blocks in use must be here
Main memory of the server | hundreds of GB. For conversations that pause
Local SSD | terabytes. Often still faster than computing a long prompt again
Shared store over the network | any server can continue any conversation
```

When does it pay to load instead of compute? Compare the two times. 32,000 tokens are 4.2 GB. From an SSD with 5 GB per second that takes 0.84 s. Computing at 10,000 tokens per second takes 3.2 s. So loading wins here. For 500 tokens the difference does not matter.

## Send the request to the right server
With ten servers and random routing, the second turn of a chat finds its cache with a chance of 1 in 10. So route by conversation or by a hash of the first blocks. But pure affinity creates hot servers: if all requests start with the same instructions, all go to one place. The usual rule is a compromise: **prefer the server with the longest matching prefix, unless its queue is too long.**

## Make it smaller
- Fewer KV heads or a window: decided with the choice of model. See Inside a modern decoder.
- 8-bit cache: half the memory. Test long inputs, because small errors add up there.
- Limit input and output per plan, and remove old tool results from long agent runs.

```real
Where: A legal assistant answers several questions in a row about the same 60,000-token file. Users read for some minutes between two questions.
Problem: The second question often takes as long as the first. In the pause, blocks of other customers pushed the file out of the GPU, so all 60,000 tokens are computed again.
Fix: Look at the hit rate per conversation turn, not only at the total. Keep the blocks of paused chats in main memory or on SSD, and load them when the user starts to type. Route the conversation to the same server.
Problem: A security test shows that a stranger can find out whether a certain contract was uploaded. The tester sends its first paragraph and measures the time. A fast first token means that someone sent the same text before.
Fix: Add a secret salt per customer to the hash, so that blocks are shared only inside one company. Share only your own public instructions between all.
Story: The Mooncake paper describes the platform behind the Kimi assistant. It uses idle CPU memory and SSDs of the GPU servers as one large shared KV store and separates prefill from decode. The authors report that Kimi could handle 75% more requests under real workloads. | https://arxiv.org/abs/2407.00079
```

@@lesson What limits a GPU: calculating, reading, FlashAttention and fewer bits
"Our GPU is at 99%" says almost nothing. A GPU has two separate limits: how fast it can **calculate** and how fast it can **read its memory**. Which one you hit decides which improvement helps. This lesson lets you estimate it with one division.

## Two ceilings
The example is an NVIDIA H100 (SXM) with 80 GB:

- **Calculation**: about 990 trillion operations per second in 16 bits. The data sheet says 1,979, but its footnote says "with sparsity". For normal matrices take half.
- **Reading**: 3.35 TB per second from its memory.

Divide: 990 ÷ 3.35 = about **295 operations for each byte**. That is the balance point. Work that does fewer operations per byte waits for memory, and the calculators stand still.

Now compare the two phases of our 8B model (16 GB of weights, about 16 billion operations per token):

| | Operations per byte read | Limited by |
|---|---|---|
| Decode, 1 request | 16 billion ÷ 16 GB = **1** | Memory. Only 0.3% of the calculators work |
| Decode, 50 requests | Up to 50 | Still memory |
| Prefill, 2,000 tokens at once | Up to 2,000 | Calculation |

```graph
node 16-bit weights 0 0 store
node KV cache 0 1 store
node Memory bus 1 0.5 queue
node Calculators 2 0.5
16-bit weights -> Memory bus: read once per step
KV cache -> Memory bus: per request
Memory bus -> Calculators: 3.35 TB/s
```

## The best possible speed, by hand
**Decode.** Each step reads the weights once and the cache of every request in the batch. With 2,500 tokens (0.33 GB) each:

| Batch | Read per step | Time per step | Tokens per second, all users |
|---|---|---|---|
| 1 | 16.4 GB | 4.9 ms | 204 |
| 16 | 21.3 GB | 6.4 ms | 2,500 |
| 64 | 37 GB | 11 ms | 5,800 |
| 164 | 70 GB | 21 ms | 7,900 |

Read the table as a story. From 1 to 16 requests, everybody together gets 12 times more, and each user is only about 30% slower (6.4 instead of 4.9 ms per token). Later the cache dominates. However large the batch, the total can never exceed 3,350 ÷ 0.33 = about 10,200 tokens per second here. **Batching shares the weights, not the caches.** So for long texts a smaller cache helps more than anything else.

**Prefill.** 2,000 tokens × 16 billion = 32 trillion operations. At the full 990 trillion per second this takes 32 ms. Real programs reach perhaps half of the peak, so plan about 65 ms.

> These are upper limits. Measure your real values and compare. At 70% of the limit there is little to gain by tuning. At 10% you have a software problem.

## FlashAttention: the same result with less traffic
Normal attention writes a table of all scores, tokens × tokens, for each head. For 8,192 tokens and 32 heads in 16 bits:

```
8,192 × 8,192 × 32 × 2 bytes = 4.3 GB, for one layer
```

This table is written to the big, slow memory, read for the softmax, written again, and read again to mix the values. The calculators wait most of the time.

**FlashAttention** cuts the table into small tiles. A tile fits into the small, very fast memory on the chip. Scores, softmax and mixing are done there, and only the finished result goes out:

```flow
Normal: scores > slow memory > softmax > slow memory > mix values > slow memory
Flash: one tile > scores, softmax, mix on the chip > running sum > next tile
```

How can softmax work on parts, when it needs the sum over the whole row? It keeps a running maximum and a running sum, and corrects the earlier result when a new tile changes them.

Three facts that interviewers check:

- It is **exact**. It is not an approximation, so quality does not change.
- The table is never stored, so extra memory grows with the length and not with its square.
- The **number of operations stays quadratic**. Twice the text still means four times the attention work.

The paper measured GPT-2 training 3 times faster. Today PyTorch and the serving engines choose such a routine by themselves. You mostly notice it when it is missing: memory runs out at long inputs.

## Fewer bits: what is really stored
**Quantization** by hand. Four weights, −0.80, 0.10, 0.35 and 1.20, shall become 4-bit numbers from −7 to 7:

1. Scale = largest absolute value ÷ 7 = 1.20 ÷ 7 = 0.171.
2. Divide and round: −5, 1, 2, 7. These small numbers and one scale are stored.
3. To use them, multiply back: −0.86, 0.17, 0.34, 1.20.

The errors are 0.06, 0.07, 0.01 and 0. Now replace 1.20 by an outlier of 12.0. The scale becomes 1.71, and the other three become 0 (−0.47, 0.06 and 0.2 round to 0). **One outlier destroys its neighbours.** That is why good methods use one scale for each small group, for example 32 or 128 weights, and treat outliers with care.

| Type | Stored | Calculated in | Helps most with |
|---|---|---|---|
| Weights only, 4 bits (GPTQ, AWQ, GGUF, NF4) | 4 bits | 16 bits, after unpacking | Memory size, decode with few users |
| Weights and activations, 8 bits (INT8, FP8) | 8 bits | 8 bits | Decode **and** prefill, large batches |
| KV cache, 8 bits | Cache in 8 bits | 16 bits | Number of users, long texts |

- **GPTQ** goes layer by layer and corrects the remaining weights for the rounding errors already made. **AWQ** looks at real inputs, finds the channels that matter most and protects them. Both need a few hundred sample texts. **GGUF** is a file format with many levels, such as `Q4_K_M`, and is common in llama.cpp and Ollama.
- Why does "weights only" hardly help prefill? Prefill waits for calculation, and the calculation is still done in 16 bits. The unpacking is even extra work.
- FP8 needs hardware that calculates in it. The vLLM table (December 2026) lists NVIDIA Ada, Hopper and AMD GPUs for it.

Decode with one user, upper limits for the 8B model: 16 bits give 209 tokens per second from the weights alone, 8 bits 419, 4 bits 838. With 164 users most of the reading is cache, and 4-bit weights save only 12 of 70 GB. **The same change can be a triumph on a laptop and hardly visible on a busy server.**

## More GPUs
| Way | What it improves | What it costs |
|---|---|---|
| Copies of the model | Total requests | Full memory for each copy |
| Tensor parallel | Time per token, and size that fits | The GPUs exchange data twice in every layer. Fast links needed |
| Pipeline parallel | Size that fits | One user gets no faster. Gaps unless many requests are running |
| Expert parallel | Large MoE models | Balance, see the lesson on mixture of experts |

Tensor parallel on 2 GPUs never gives exactly twice the speed. Each keeps half of every matrix, reads half as many bytes, and then waits for the exchange. The more GPUs, the larger the share of waiting.

## Diagnosis
| Measurement | Meaning | Try |
|---|---|---|
| Decode slow with few users, calculators mostly idle | Memory speed | Fewer bits, speculative decoding |
| First token slow, short queue | Calculation in prefill | Prefix cache, shorter prompts, FP8 |
| Time per token grows with the length of chats | Cache reading | Shorter context, fewer KV heads, 8-bit cache |
| GPU usage goes up and down | Waiting for the CPU: tokenizing, network, images | Look at the CPU, move this work to other processes |
| All fine, but slow after minutes | Heat or power limit | Clock speed in `nvidia-smi` |

The usage in `nvidia-smi` only means that **some** program ran on the GPU during the interval. A decode with one user shows close to 100%, although 0.3% of the calculating power is used.

```real
Where: A start-up serves an 8B model for summaries of long phone calls: 12,000 tokens in, 200 out. The GPU bill is the largest cost.
Problem: The team converts the model to 4 bits and expects half the time. The first token takes as long as before, because reading 12,000 tokens is calculation, and that is still done in 16 bits.
Fix: Calculate first which phase dominates. Here 12,000 input tokens stand against 200 output tokens, so prefill is the target: FP8, a shorter transcript without small talk, and a shared prefix for the instructions.
Problem: On paper the new GPU has twice the operations per second, but the chat product becomes only 15% faster.
Fix: For decode compare memory bandwidth, not operations per second. Ask the seller for both numbers and for the footnotes, and rent one card for a day with your own traffic before buying ten.
```

@@lesson Inside an inference server: one step at a time, and how it fails
A server for language models is a loop, like an event loop. In each round it decides **who may take part**, runs the model once, and hands out the new tokens. Nearly every production problem can be explained with this loop.

## The life of one request
```seq
Client -> API: POST, stream = true
API -> Scheduler: token numbers, waiting queue
Scheduler -> KV blocks: find prefix, reserve blocks
Scheduler -> GPU: step with prefill pieces and decodes
GPU --> Scheduler: scores for the next token
note: Choose a token, check stop rules
Scheduler --> API: new token
API --> Client: text piece, as an event
note: Repeat until end token, limit, or the client leaves
Scheduler -> KV blocks: give blocks back
```

The parts that candidates forget are the ends: **stop rules** (end token, stop text, maximum length), and the **client that leaves**. If nobody notices the closed connection, the server writes 2,000 tokens for an empty chair.

## What one step contains
Every step has a budget of tokens, here 512. The scheduler fills it in this order:

1. All running decodes, 1 token each. They come first, so that visible text keeps flowing.
2. The rest goes to prompts that are waiting. A prompt that is too long is cut (chunked prefill).

Requests A, C and D are writing. B arrives with 1,200 tokens:

| Step | Decodes | Prefill of B | B is ready? |
|---|---|---|---|
| 1 | 3 | 509 | No, 691 left |
| 2 | 3 | 509 | No, 182 left |
| 3 | 3 | 182 | Yes, gets its first token |
| 4 | 4 | 0 | B writes with the others |

With a budget of 2,048, B would be ready after one step. But this step takes longer, and A, C and D see a pause. So the budget is the lever between a fast first token and smooth writing. When a request ends, its place is free in the **next** step. That is continuous batching.

## Speculative decoding, with the rule
The lesson Serving at scale shows the idea: a small model guesses, the large one checks several tokens in one pass. Why is the result still that of the large model? Because of the acceptance rule. For a guessed token, compare the two probabilities:

- Draft gives it 0.60, the large model 0.45. **Accept with probability 0.45 ÷ 0.60 = 75%.**
- Draft gives it 0.30, the large model 0.50. The ratio is above 1, so always accept.
- If it is rejected, draw a new token from the part where the large model is *higher* than the draft, and throw away the later guesses.

Tokens that the draft likes too much are thrown out just often enough. In total, exactly the distribution of the large model remains.

Variants need no separate model: extra heads on the large model that guess several tokens ahead, or **n-gram lookup**, which copies from the prompt. Lookup is excellent for editing a text, where most of the answer already stands in the input.

Why it helps with few users: decode waits for memory, and checking five tokens reads the weights only once. Why the gain shrinks with many: the weights are already shared by the whole batch, and the spare calculating power is needed for the prefill of new requests. Each rejected guess wastes a part of it. The result can even be slower, so measure it at your real load.

## Forcing a format
For JSON, a grammar decides after each token which tokens are allowed next. The scores of all others are set to minus infinity before softmax. The model cannot choose them. This costs little per step, but a large schema has to be translated first, and the first request waits. The AI Tools topic explains the details.

## How it fails, and how you see it
| Failure | What users see | What you measure | First reaction |
|---|---|---|---|
| More requests than capacity | Long wait for the first word | Waiting requests rise, all else normal | Limit the queue, answer 429 early, add copies |
| Cache full | Answers freeze and continue | Preemptions, cache usage near 1 | Fewer simultaneous requests, shorter outputs |
| Endless answers | One user blocks a place for minutes | Output length at the limit, reason "length" | Maximum length, check end token and chat template |
| Wrong chat template after an update | Strange or endless text, no error | Quality test, share of "length" endings | Roll back, compare old and new prompt as tokens |
| Memory of the **CPU** grows | Crash after hours | Main memory, not GPU memory | Restart in a rota, then search the leak |
| One GPU of a group fails | All requests of this group stop | Health check of a real request | Replace the whole group, not the card |
| Overflow to NaN | "!!!!" or one repeated character | Share of answers with one repeated token | Take the server out, check precision and card |
| Slow start of new copies | Peak is over before help arrives | Time from start to first good answer | Keep spare copies, keep weights on local disk |

Two rules follow. A health check must send **a real, short request** and compare the answer. An open port only proves that the web part lives. And quality needs its own alarm, because most entries in the middle of this table produce status 200.

## Overload feeds itself
Clients time out after 30 seconds and try again. The server still works on the old request. Now it has both. More waiting leads to more timeouts, and the useful output falls to nearly zero although the GPU is fully busy.

```timeline
unit s
Request 1: 0-20! waits; 20-30 answers; 30-45! writes for nobody
Retry of 1: 30-60! waits behind the others
```

What breaks the circle:

1. Refuse **early**, when the expected waiting time is longer than the client's patience.
2. Stop work for clients that have left.
3. Drop requests from the queue that are older than the limit.
4. Clients retry at most once or twice, with growing and random waits.

The topics Distributed Systems and Caching explain the same pattern as *metastable failure*.

## Deploying a new version
Loading 141 GB from a disk with 2 GB per second takes 70 seconds, plus compiling and warming up. So: start the new copy, send test requests, compare with fixed answers, then move the traffic slowly. The old copy gets no new requests but finishes its open answers (*draining*), which can take minutes. Its prefix cache dies with it, so expect slower first tokens right after each release.

```real
Where: A company runs its own model for 3,000 employees on eight servers. Updates come every two weeks.
Problem: After an update everything is green: no errors, fast answers. But 4% of the answers run to the maximum length and repeat themselves. The new image contained a chat template without the end marker.
Fix: Add two signals to the release check: the share of answers that end by "length", and 50 fixed questions compared with the old version. Both would have shown it before the first employee did.
Problem: At nine o'clock the queue grows, clients time out and repeat, and the servers finish answers nobody waits for. The system recovers only when people go to lunch.
Fix: Limit the queue to what can be answered in 10 seconds, cancel on disconnect, and allow one retry with a random delay. Under a peak, some users now get a clear "busy" within a second, and the rest get normal answers.
Story: Mistral AI described in January 2026 a vLLM server for prefill and decode on separate machines, whose main memory grew by about 400 MB per minute, without any error, until it ran out hours later. The cause lay in a communication library below, which intercepted memory calls and kept released areas in an unlimited queue. Python tools could not see it. | https://mistral.ai/news/debugging-memory-leak-in-vllm
```

@@quiz
? In a transformer block, which part lets tokens exchange information with each other?
- The feed-forward network
- The normalisation
+ The attention layer
- The output head
! Feed-forward and normalisation work on each token alone. Only attention mixes information between positions.
? A Llama-style model has vector size 4,096 and feed-forward width 14,336. About how many weights does the feed-forward part of one block have?
- 59 million
- 117 million
+ 176 million
- 470 million
! SwiGLU uses three matrices: 3 × 4,096 × 14,336 = 176,160,768. The older design with two matrices would give 117 million.
? What does the residual connection do?
+ It adds the input of a part to its output
- It removes weights that are close to zero during training
- It copies the weights of the first block to the last
- It stores keys and values for the next token
! Each part only has to learn a change. The direct path also helps gradients to reach the early blocks.
? A model has 7 billion parameters. How much memory do the weights need in 16-bit numbers?
- About 3.5 GB
- About 7 GB
+ About 14 GB
- About 56 GB
! 7 billion × 2 bytes = 14 GB. The KV cache and working memory come on top.
? How was BERT mainly pre-trained?
- By predicting the next token from left to right
+ By guessing hidden tokens from the text on both sides
- By comparing chosen and rejected answers
- By translating sentences between languages
! This is masked language modelling. 15% of the tokens are chosen for prediction.
? You must order 100 search results as well as possible for one query. Which model type fits best?
+ A cross-encoder that reads query and document together
- A bi-encoder that compares two stored vectors
- A decoder that writes a new document for each result
- A tokenizer that counts the words both texts have in common
! A cross-encoder judges the pair together. It is too slow for millions of documents, but fine for 100.
? Why should you not use the raw vectors of a pre-trained BERT as sentence embeddings?
- They are too long for a database
- They change with every request
- They can only be used on a GPU, and search servers have none
+ They were not trained so that similar sentences are close together
! Embedding models get extra training on pairs of similar texts. Without it, distances say little about meaning.
? A decoder is trained on the text "The train leaves". What is the label at the position of "The"?
- "The"
+ "train"
- "leaves"
- There is no label, because it is the first token
! Labels are the input shifted by one. Each position must predict the token that follows it.
? The training loss of your new decoder falls almost to zero within minutes. What is the most likely reason?
- The learning rate is too low, so the weights hardly change
- The model has too few layers
+ The labels were not shifted, so the model copies its input
- The perplexity was calculated without a logarithm
! If the label equals the input token, the task is trivial. A loss that looks too good is a warning.
? Which phase is mainly limited by memory speed and not by computing power?
- Prefill of a long prompt
+ Decode of single tokens
- Tokenizing the text
- Computing the loss in training
! In decode the GPU reads all weights for very few tokens. That is why batching many requests helps so much.
? In cross-attention, where do the keys and values come from?
- From the tokens that the decoder has written
- From the embedding table
- From the previous request
+ From the output of the encoder
! The queries come from the decoder. Keys and values come from the source, so they are computed once and kept.
? Which mask is used in the cross-attention of a translation model?
- A causal mask on the source text
- A random mask on 15% of the source, as in BERT training
+ No causal mask, because the whole source is known
- A mask that hides the first token only
! Only the decoder's self-attention needs the causal mask. (Empty padding positions are still hidden.)
? Two models have the same size and layers. Model A has 32 KV heads and model B has 8. What is true?
+ The KV cache of B is a quarter of the size
- The KV cache of B is four times larger
- B can only handle a quarter of the context
- Both need the same cache, because the parameters decide it
! Cache per token grows with the number of KV heads. Sharing them is the idea of grouped-query attention.
? Mixtral 8x7B has 46.7 billion parameters and uses about 12.9 billion per token. How much memory do the weights need in 16 bits?
- About 13 GB
- About 26 GB
- About 47 GB
+ About 93 GB
! All experts must be in memory, because the next token may need any of them: 46.7 × 2 = 93 GB.
? What did the Chinchilla paper recommend for a fixed training budget?
- Always train the largest model that fits in memory
+ Increase model size and training text in equal proportion
- Use the same amount of text for every model size
- Stop training as soon as the loss starts to fall more slowly
! When the size doubles, the number of tokens should double too. Its own model used about 20 tokens per parameter.
? What data does DPO need?
- Only a large collection of raw text
- Tasks with a program that checks the result
- Vectors of similar documents
+ Prompts with a preferred and a rejected answer
! DPO trains directly on these pairs and needs no separate reward model.
? About how much memory do the training states need per parameter with Adam and mixed precision?
- 2 bytes
- 4 bytes
+ 16 bytes
- 64 bytes
! 2 for weights, 2 for gradients, 4 for the 32-bit copy and 4 + 4 for the two Adam values.
? What does FSDP do that normal data parallel training does not?
- It averages the gradients of all GPUs
+ It splits weights, gradients and optimizer states over the GPUs
- It trains several different models at once and averages them at the end
- It removes the need for communication between GPUs
! Normal data parallel keeps a full copy on every GPU. FSDP saves memory and pays with network traffic.
? A training run is interrupted 8 times a day. What reduces the lost work most directly?
- A larger vocabulary
- A longer context window
- Fewer log messages
+ Writing checkpoints more often
! On average, each interruption loses half of the interval between two checkpoints, plus the restart time.
? A server produces many tokens per second, but most users wait 20 seconds for the first word. Which metric shows the problem best?
- Tokens per second in total
- GPU usage
+ Goodput: requests per second that meet the time limits
- Number of parameters
! Total throughput and GPU usage can both look excellent while every user waits too long.
? What does chunked prefill prevent?
+ A long new prompt freezing the answers that are already running
- Two users seeing the same answer
- The model from using more than one GPU for the same single request
- The tokenizer from splitting rare words
! The prompt is processed in pieces, mixed with the running decodes, so that the other users keep getting tokens.
? One GPU handles 160 requests at the same time, and each one takes 16 seconds. About how many requests per second is that?
- 2.5
+ 10
- 16
- 2,560
! Little's law: 160 ÷ 16 = 10 per second. Then leave some reserve for peaks.
? In speculative decoding, the draft model guesses a wrong token. What happens?
- The wrong token is sent to the user and corrected later
- The whole answer starts again from the first token
+ The large model replaces it, and the guesses after it are thrown away
- The large model is changed a little, so that it agrees with the draft next time
! The large model decides. Correct guesses before the error are kept, so the result keeps the quality of the large model.
? Which signal is best for scaling an LLM server automatically?
- CPU usage of the server
- The GPU usage percentage alone
- The number of files on disk
+ Waiting requests together with cache usage
! GPU usage is near its maximum even with a small load. The queue and the cache show whether new requests can be served.

? In the training loop, which step changes the weights?
- The backward pass
- Gradient clipping
+ The optimizer step
- The evaluation
! The backward pass only calculates gradients, and clipping limits their length. AdamW then turns them into new weights.
? A model has a vocabulary of 50,000 tokens. Its very first training loss is 25. What does that suggest?
- Normal, because the weights are still random
+ A bug, since about 10.8 is expected
- The learning rate is too low
- The batch is too large
! With small random weights all tokens are about equally likely, so the loss should be near ln(50,000) = 10.8.
? Two gradients are 6 and 8. The clipping limit is 5. What remains?
+ 3 and 4
- 5 and 5
- 1 and 3
- 6 and 5
! The length is √(36 + 64) = 10. All values are multiplied by 5 ÷ 10, so the direction stays the same.
? You restore a run from a checkpoint that has only the weights. What is the most likely effect?
- The model has to learn everything again
- Nothing, the weights are the whole state
- The vocabulary no longer fits
+ The loss jumps, because Adam's averages are lost
! m and v start again at zero, and the data position is lost too. A checkpoint needs all of them.
? BERT is trained on a text of 200 tokens. At about how many positions is a loss computed?
- 1
+ 30
- 160
- 200
! About 15% of the tokens are chosen. All others only provide context. A decoder would learn at every position.
? A router gives four experts the scores 3, 1, 3 and 0, and the top 2 are used. Which weights do they get?
- 0.75 and 0.25
- 0.43 and 0.43
- 3 and 3
+ 0.5 and 0.5
! Softmax runs only over the chosen scores. 3 and 3 are equal, so each expert counts half.
? A block of the KV cache holds 16 tokens. Two requests share exactly their first 40 tokens. How many tokens can be reused?
- 16
+ 32
- 40
- 48
! Only full blocks have a hash. 40 tokens fill two blocks of 16, and the remaining 8 are computed again.
? Several finished requests leave their blocks in the free list. Which block of a request should be evicted first?
- Its first block, because it is the oldest
- A random block, to be fair
+ Its last block, because others rarely share it
- The block with the most common words
! Beginnings are shared by many requests. A last block can only match a request with the whole same text.
? What does FlashAttention change?
+ It avoids writing the big score table to slow memory
- It skips tokens that seem unimportant
- It makes the work grow linearly with the text
- It stores the weights with fewer bits
! The result is exact, and the number of operations is still quadratic. Only the traffic to memory and the extra memory fall.
? A 4-bit version with 16-bit calculation is used for long inputs and very short answers. What improves clearly?
- The time to the first token
- The quality of the answers
- The number of operations per token
+ The memory needed for the weights
! Long input means prefill, and prefill is limited by calculation, which still runs in 16 bits.
? In speculative decoding the draft gives a token probability 0.8, the large model 0.2. How often is the token accepted?
- Never
+ In 25% of the cases
- In 80% of the cases
- Always
! The rule is large ÷ draft = 0.2 ÷ 0.8, at most 1. So the result keeps the distribution of the large model.
@@qa
? {0-1} What are the main parts of a transformer block?
! Attention, a feed-forward network, two normalisations and two residual connections. Attention mixes information between tokens. Feed-forward processes each token alone. Normalisation keeps the numbers in a good range. The residual connections add the input back, so that each part learns only a change.

```flow
Norm > Attention > Add input > Norm > Feed-forward > Add input
```

A model such as Llama 3.1 8B repeats this block 32 times. The shape of the data is the same before and after each block.
? {0-1} Encoder, decoder, encoder-decoder: what is the difference in one minute?
! An **encoder** reads the whole text in both directions and returns vectors or labels. Example: BERT for search or moderation. A **decoder** sees only the left side and writes the next token, again and again. Example: GPT-style chat models. An **encoder-decoder** reads one input completely and then writes an output that looks back at it. Example: Whisper for speech to text.

I choose by the output: label or vector, free text, or a fixed conversion.
? {0-1} What does "8B" in a model name tell you, and what does it not tell you?
! It says that the model has about 8 billion weights. From that I can estimate memory: 16 GB in 16 bits, about 4 GB in 4 bits.

It does not tell me the quality, the context size, the number of KV heads or the languages. Two models with 8B can need very different cache memory. For a mixture of experts I also ask how many weights are active per token.
? {0-1} What is a base model, and when would you use one?
! A base model has only been pre-trained, so it continues text. If I ask a question, it may add more questions. For an application I take the instruct or chat version.

A base model is useful as the start for my own fine-tuning, when I want full control over the format, or for plain text completion.
? {0-1} What is BERT used for today, when everybody talks about LLMs?
! For tasks where the output is a label, a score or a vector: spam and abuse detection, sorting tickets, finding names and amounts, embeddings and reranking in search. The model is small, needs one pass and can run on a CPU.

Many LLM systems contain such a model. In RAG, the embedding model and the reranker are often encoders.
? {0-1} What is masked language modelling?
! The training task of BERT. Some tokens are hidden, and the model guesses them from the words on both sides:

```cells
Input: the, bus, *[MASK], at, eight
Answer: -, -, *arrives, -, -
```

15% of the tokens are chosen. Because both sides are visible, the model learns good vectors for understanding. It does not learn to write text from left to right.
? {0-1} What is a logit?
! A raw score from the last layer, before softmax. For each position the model gives one logit per vocabulary entry, for example 128,256 numbers. Softmax turns them into probabilities that sum to 1.

Logits can be negative and have no fixed range. Temperature divides them before softmax, and a grammar for JSON output sets the logits of forbidden tokens to minus infinity.
? {0-1} What is the difference between training and inference?
! In training the model sees the right answer, computes the loss and changes its weights. In inference the weights stay fixed, and the model only computes an output.

Training needs much more memory, because it also stores gradients and optimizer states: about 16 bytes per parameter and not 2. In training a decoder handles all positions of a text at once. In inference it writes token by token.
? {0-1} Why is the first token slow and the rest fast?
! Before the first token, the model must process the whole prompt. This is called prefill. After that, each step processes only one new token, because the keys and values of the old ones are cached.

So a long prompt makes the first token slow. Waiting in the queue counts as well. To improve it: shorter prompt, a cached prefix, less waiting.
? {0-1} What does a sequence-to-sequence model do? Give two examples.
! It turns one sequence into another, and the lengths may differ. Translation: English sentence in, German sentence out. Speech recognition: 30 seconds of audio in, text out.

The usual shape is an encoder that reads the input and a decoder that writes the output. T5, BART and Whisper work like this.
? {0-1} What is distillation?
! A small student model learns from a large teacher. It copies the teacher's probabilities or is trained on answers that the teacher wrote. The result is faster and cheaper, with some loss of quality.

DistilBERT is a known example: about 40% smaller than BERT, and it kept 97% of its score on a set of language tasks. I would check the teacher's licence and test the student on new kinds of input.
? {0-1} What is a checkpoint, and what must it contain?
! A saved state of a training run, so that it can continue after a crash. Weights alone are not enough. I also save optimizer states, step number, learning rate schedule, random state and the position in the data.

I store it outside the training machine, keep several of them, and test the restore before the long run.
? {0-1} What do TTFT and TPOT mean, and which one matters more?
! TTFT is the time until the first token appears. TPOT is the time for each token after it.

Total time = TTFT + (tokens − 1) × TPOT. In a chat both matter: the first token shows that something happens, and about 20 tokens per second is faster than most people read. For a night job neither matters much. There I look at the total tokens per hour.
? {1-2} Count the parameters of BERT-base roughly, without a computer.
! Vector size d = 768, 12 blocks, feed-forward width 3,072, vocabulary 30,522.

- Embeddings: 30,522 × 768 = 23.4 million, plus positions, about 23.8 million.
- Attention per block: 4 × 768² = 2.36 million.
- Feed-forward per block: 2 × 768 × 3,072 = 4.72 million.
- One block: 7.1 million. Twelve blocks: 85 million.

Together about 109 million. The paper says 110 million. A quick rule for this design is 12 × d² per block.
? {1-2} Why does the number of attention heads not change the parameter count?
! Because the vector is divided. With d = 768 and 12 heads, each head uses 64 numbers. Its query matrix is 768 × 64, and 12 of them together are again 768 × 768. With 24 heads of 32 numbers the total is the same.

It changes if the config sets a head size that is not d ÷ heads, or if KV heads are shared as in grouped-query attention.
? {1-2} Pre-norm or post-norm: what is the difference?
! Post-norm normalises after the residual addition, as in the first transformer. Pre-norm normalises the input of each part and leaves the direct path untouched. GPT-2 and most later models use pre-norm.

With pre-norm, the gradient has a clean path through all blocks, so deep models train more stably. It needs one more normalisation at the very end, before the output head.
? {1-2} You need 40 intent classes for support messages. How do you use BERT for that?
! I put a linear layer on the `[CLS]` vector: 768 × 40 weights plus 40 bias values = 30,760. I fine-tune the whole model with a small learning rate on labelled messages.

Before that I look at the class balance and at messages with two intents. I measure recall and precision per class, not only accuracy. Messages below a confidence limit go to a person or to an LLM. If I have only a few examples per class, I start with an LLM prompt and use it to help create labels.
? {1-2} Mean pooling or the CLS vector: which one gives the better embedding?
! The one that the model was trained with. The model card says which. If a model was trained with mean pooling and I take the CLS vector, the search still returns something, but clearly worse. No error appears, so this bug is easy to miss.

With mean pooling I must leave out the padding positions. Otherwise the same sentence gets a different vector depending on the batch.
? {1-2} Why is a cross-encoder more accurate than a bi-encoder, and why not use it everywhere?
! It reads query and document together, so every query token can look at every document token. A bi-encoder must press each text into one vector before it knows the other.

But the cross-encoder needs one pass per pair. For 10 million documents that is 10 million passes for each search. So I use the bi-encoder to find about 100 candidates and the cross-encoder to order only these.
? {1-2} Why is the KV cache not useful in BERT?
! The KV cache avoids repeated work when text is generated token by token. BERT does not generate. It reads the whole text in one pass, so there is nothing to reuse between steps.

There is a second reason: in an encoder each token sees the right side too. If I add a word at the end, all earlier vectors change, so stored keys and values would be wrong. The causal mask is what makes caching possible.
? {1-2} What does perplexity measure, and why can two models not always be compared with it?
! It is e to the power of the average loss per token. A value of 5 means that the model is about as unsure as with a choice of 5 equally likely tokens.

Two models with different tokenizers cut the text into different tokens, so "per token" does not mean the same. Low perplexity also does not prove that a model follows instructions well. I use it to compare versions of the same model on the same text.
? {1-2} How does an encoder-decoder cache work during generation?
! There are two caches. The self-attention cache of the decoder grows by one position for every written token. The cross-attention cache holds keys and values of the encoder output. It is computed once and then stays the same size.

For `whisper-large-v3` the second one covers 1,500 audio positions, no matter if the audio contains one word or a hundred.
? {1-2} What is grouped-query attention, and what do you gain?
! Several query heads share one set of keys and values. Llama 3.1 8B has 32 query heads and 8 KV heads, so 4 queries share one.

The gain is a KV cache of a quarter of the size, 128 KiB per token and not 512. So more users or longer texts fit, and decode reads less memory. The cost is a small loss in quality compared with separate keys. One single KV head (multi-query) saves even more and can lose more.
? {1-2} A colleague says: "This MoE model has only 13B active parameters, so it fits on our 24 GB GPU." Correct?
! No. Active parameters decide the computing time. Memory needs **all** of them, because the next token may use other experts. Mixtral has 46.7 billion weights in total: 93 GB in 16 bits, and about 23 GB in 4 bits. Even in 4 bits, no space for the cache would remain on 24 GB.

Some tools keep part of the experts in normal memory. It then runs, but slowly.
? {1-2} RLHF and DPO: when would you choose which?
! For a small team I choose DPO. It needs pairs of good and bad answers and works almost like normal fine-tuning. RLHF trains a separate reward model and then uses reinforcement learning. That is more work and less stable, but it can score new answers during training.

If a program can check the answer, for example with unit tests, reinforcement learning with that check is the better idea. In all cases I first ask if a better prompt or SFT is enough.
? {1-2} Your team wants to "fine-tune the model on our 5,000 help articles" so that it knows them. What do you say?
! I ask what should improve. For facts, RAG is better: articles change, I can show the source, and I can respect access rights. Fine-tuning on articles teaches style more reliably than facts, and an old fact is hard to remove.

Fine-tuning makes sense for a fixed format, a tone, or a narrow task with many examples. Both can be combined: RAG for the facts and a small adapter for the behaviour.
? {1-2} Data, tensor and pipeline parallelism: explain them with a kitchen.
! **Data**: four cooks each make the complete menu for different tables. At the end they agree on changes to the recipe. **Tensor**: four cooks work on the same dish at the same second, so they must talk all the time. **Pipeline**: one prepares, one cooks, one decorates. A plate moves along, and at the start the last cook waits.

So tensor parallel needs the fastest connection. Pipeline needs little traffic but has gaps. Data parallel is simplest, but each cook needs the full set of equipment.
? {1-2} Why use bfloat16 for training and not float16?
! Both have 16 bits. bfloat16 has 8 bits for the exponent, like a 32-bit number, so it covers the same range with fewer digits. float16 has only 5, and its largest value is 65,504. Large values overflow to infinity, and small gradients become 0.

With float16 I need loss scaling. With bfloat16 usually not. In both cases the main copy of the weights stays in 32 bits, because tiny updates would disappear in 16.
? {1-2} Out of memory during fine-tuning. What do you try, and in what order?
! 1. Check the longest example and set a maximum length.
2. Smaller batch per GPU with gradient accumulation, so that the total batch stays the same.
3. bfloat16 if it is not used yet, and activation checkpointing.
4. LoRA or QLoRA, because then only small matrices need optimizer states.
5. Several GPUs with FSDP.

I also check whether the error comes at the start or later. Later often means one unusually long batch or a memory leak, for example a list that keeps loss tensors.
? {1-2} How does prefix caching work, and why can one changed word destroy it?
! The server keeps the keys and values of prompt blocks. A new request that begins with the same tokens can reuse them, so prefill gets shorter. In vLLM each block has a hash over its own tokens and everything before it.

If a word near the start changes, its block and all blocks after it get a new hash. So fixed rules and tool definitions go first, and date, user name and question go last. The effect is only on the first token, not on the writing speed.
? {1-2} You have a load test result: 12 requests per second per server. How many servers for a peak of 200?
! Not 200 ÷ 12 = 17, because then there is no reserve. With 30% free I plan 8.4 per server: 200 ÷ 8.4 = 23.8, so 24. Then I add servers for a failure, for example one per zone.

I also ask how the 12 was measured: real prompt lengths, real output lengths, and within which time limits? A test with short prompts gives a number that means nothing in production.
? {2-3} A new model has the same parameter count, but only a quarter of the users fit on the server. Explain.
! The weights are the same size, so the difference is in the cache. I compare KV heads, layers, head size and attention window in the two configs. If the old model had 8 KV heads and the new one 32, each token needs four times the cache.

Other possible reasons: the new config has a longer default context and the server reserves more, the cache type changed from 8 to 16 bits, or the old model used a sliding window. The engine's start log normally prints how many tokens fit in the cache, so I compare that line first.
? {2-3} Your fine-tuned decoder has a very low loss but produces nonsense. Where do you look?
! First the labels. Many libraries shift them inside the model. If my code shifts them too, the model learns the token after the next one. If nothing shifts them, it learns to copy its input.

Then: is the loss computed on padding, or are the answer tokens masked by mistake? Is the chat template in use the same as in training? Is the end token part of the labels? The fastest test is to train on ten examples and see if the model can repeat them exactly. If not, there is a bug and not a data problem.
? {2-3} How would you make a model with an 8,000-token context work with 32,000 tokens?
! With RoPE models I can scale the rotation, so that positions are pressed closer together, and then train a little more on long texts. Many configs contain this as `rope_scaling`. Without the extra training, quality at long range usually suffers.

Then memory: four times the tokens is four times the cache per user. And I must test it. I hide facts at different depths and ask questions that need two distant parts. Before all this I ask whether retrieval would solve the task more cheaply, or whether a model with a long context already exists.
? {2-3} When does splitting prefill and decode onto different servers pay off?
! When long prompts disturb running answers, and when both time limits are strict. Prefill needs computing power and decode needs memory speed, so I can choose and scale the two groups separately. The slowest token times get better.

The cost: the cache must move over a fast network, there are two pools to plan, and more parts can fail. The vLLM documentation says clearly that it does not raise throughput by itself. For a small system I use chunked prefill first, because it solves much of the same problem on one server.
? {2-3} You turned on speculative decoding. At night it is faster, at noon slower. Why?
! At night the GPU has free computing power, so checking five guessed tokens in one pass costs little. At noon the batch is full. Now the draft model and the rejected guesses take power away from other requests.

I look at the acceptance rate for each type of traffic and at the batch size. Then I use fewer draft tokens, or switch it off above a certain load. Text that repeats its input, such as code edits, often accepts more guesses. The output quality should not change, because the large model decides about every token.
? {2-3} How do you stop one company from slowing down all other customers of your LLM service?
! Three levels. At the entrance: limits in tokens per minute for each customer, with input plus maximum output reserved in advance. In the queue: one queue per customer, served in turn, so that 50,000 jobs of one company cannot stand in front of everybody. On the server: a maximum of simultaneous requests and of context length for each customer.

Very large customers get their own pool. Batch work gets its own lower priority. And I show usage and waiting time per customer on the dashboard. Without that I notice the problem only through complaints.
? {2-3} How do you roll out a quantized version of a model safely?
! I compare both versions on the same test set, question by question: normal cases, long inputs, numbers, code, JSON output and each important language. I set the limits before the test. Then I send copies of real traffic to the new version without showing the answers, and compare refusals, length and format errors.

After that: 1% of users, then 10%, with the old version still loaded, so that going back takes seconds. Speed is measured at real load, because fewer bits do not always mean faster. I log the version with every answer.
? {2-3} Embed 100 million documents, and keep the search working during a model change. How?
! First the size: 100 million × 400 tokens = 40 billion tokens. At 100,000 tokens per second and GPU, that is 111 GPU hours, so 14 hours on 8 GPUs. I sort by length to waste less padding. I put packages in a queue, each with an ID, so that a repeated package overwrites and does not duplicate.

For the change: vectors of two models cannot be compared. I build a second index, send new documents to both, compare the search quality on a test set, and then switch the reading side. The old index stays for some days in case we must go back.
? {2-3} When would you train your own small model instead of using an LLM through an API?
! When several of these are true: the task is stable and narrow, the output is a label or a vector, the volume is high, answers must come in a few milliseconds, or the data may not leave our systems. And we need people who maintain it.

I would start with the API to learn what the task really is. Its checked answers become training data, if the terms allow it. Then I train the small model, let both run side by side, and keep the large one for unclear cases. The hidden cost is not the training. It is the labels, the monitoring and the regular retraining.
? {0-1} Walk me through one step of training a language model.
! I take a batch of text windows and shift a copy by one token, so that every position has the next token as its target. The model predicts a probability for each word at each position. The loss is the average of −ln(probability of the right word).

```flow
Batch > Forward pass > Loss > Backward pass > Clip gradients > AdamW step > Zero gradients
```

Backpropagation calculates how each weight influenced the loss. I limit the length of all gradients, and the optimizer changes the weights by a small step whose size comes from a schedule. Every few hundred steps I evaluate on text the model has never seen, and I save a checkpoint.
? {0-1} Why does training need a validation set if the loss is falling?
! Because the training loss can fall for a bad reason: the model learns the texts by heart. On text it has never seen, memorising does not help. If the training loss falls and the validation loss rises, I stop or get more data.

It must be really separate. If the same article is in both sets, for example as a copy on another website, the number looks too good.
? {1-2} Why AdamW and not plain gradient descent? What does it cost?
! Plain gradient descent uses the same step size for every weight, but gradients differ by orders of magnitude between layers. Adam divides the average gradient by its usual size, so each weight moves by a sensible step. The average also smooths the noise of single batches. The W means that weight decay is applied to the weight directly and not mixed into the gradient.

The cost is memory: two 32-bit numbers per weight. For 8 billion weights that is 64 GB only for the optimizer.
? {1-2} Why does BERT hide only 15% of the tokens, and why are some not replaced by the mask?
! If too many are hidden, there is too little context to guess from. If too few are hidden, each expensive pass teaches little. 15% is the compromise in the paper, not a law.

Of the chosen tokens, 80% become the mask, 10% a random word and 10% stay. In real use no mask appears. If the model saw only masks at the tested positions, it could learn to work only there. Because a normal word may also be tested or wrong, it must build good vectors everywhere.
? {1-2} How does the router of a mixture-of-experts model work, and what can go wrong?
! The router is a small matrix. It gives each expert a score for the token, the top k are chosen, and softmax over these k scores gives the mixing weights. The chosen experts run, and their outputs are added with these weights.

In training the router can collapse: a few experts get all the tokens. An extra loss or a bias per expert keeps the balance. In serving, popular experts overload one GPU, and all others wait for it. I measure tokens per expert and copy the popular ones.
? {1-2} Explain what happens in the KV cache on a hit, a miss and when it is full.
! The cache is divided into blocks of some tokens. Each full block has a hash of its tokens and everything before it. For a new request the server looks up the blocks from the start.

- **Hit**: the block is reused and its user counter goes up. No calculation for these tokens.
- **Miss**: from the first miss on, all tokens are computed and get new blocks.
- **Full**: blocks without users are evicted, oldest first. If all blocks are in use, a running request is preempted: its blocks are dropped and computed again later.

I watch hit rate, usage and preemptions. A few preemptions are normal at a peak. Constant preemption means too many requests were let in.
? {2-3} Is decode limited by calculation or by memory? Prove it with numbers.
! By memory. An 8B model in 16 bits has 16 GB of weights and needs about 16 billion operations per token. That is one operation per byte. A GPU such as the H100 can do about 990 trillion operations but reads only 3.35 TB per second, so it could do about 295 operations per byte. With one request it uses 0.3% of its power.

Batching improves this, because the weights are read once for all. But every request also reads its own cache. With 0.33 GB each, the total cannot pass about 10,000 tokens per second. After that only a smaller cache or more GPUs help.
? {2-3} You quantized the model to 4 bits, and the server is not faster. Why?
! First I ask which phase dominates. With long inputs it is prefill, which is limited by calculation. 4-bit weights are unpacked and calculated in 16 bits, so nothing is gained there. For that, FP8 on suitable hardware helps.

With many users, decode reads mainly KV caches. For 164 requests in my example, the weights are 16 of 70 GB per step, so 4 bits save only 12 GB. The freed memory still has a value: I can take more requests or longer texts. For a single user on a small machine the same change is a large gain.
? {2-3} Your LLM server is overloaded. The GPU works at 100%, but hardly any user gets an answer. Explain and fix it.
! Clients have a timeout and repeat. The server continues with requests whose clients have left, so most of its work is useless, and the retries make the queue longer. It does not recover by itself, even when the traffic returns to normal.

Immediately: limit the queue, drop old entries, cancel work when a client disconnects, and answer 429 at once for the rest. If needed, I clear the queue. Then I fix the clients: few retries, growing and random delays.

For the future I alert on goodput, the answers that arrive in time, and not on GPU usage. I load test **above** capacity to see that the system refuses politely and does not collapse.
? {2-3} What do you put into a health check for an LLM server?
! Three levels. **Alive**: the process answers. A failure restarts it. **Ready**: the weights are loaded and a short real request with a known answer returns the expected text within a limit. Only then does it get traffic. **Quality**, from outside and every few minutes: some fixed questions, plus the share of answers that hit the length limit or repeat one token.

I keep the first one very simple. If "alive" runs a full generation, a busy server looks dead, is restarted, and the others get its load. That turns a peak into an outage.
@@sources
- Attention Is All You Need | https://arxiv.org/abs/1706.03762
- BERT paper | https://arxiv.org/abs/1810.04805
- T5 paper | https://arxiv.org/abs/1910.10683
- BART paper | https://arxiv.org/abs/1910.13461
- Whisper paper | https://arxiv.org/abs/2212.04356
- Whisper large-v3 model card | https://huggingface.co/openai/whisper-large-v3
- Study of invented text in Whisper transcripts | https://arxiv.org/abs/2402.08021
- DistilBERT paper | https://arxiv.org/abs/1910.01108
- ModernBERT, Hugging Face blog | https://huggingface.co/blog/modernbert
- FineWeb-Edu data set card | https://huggingface.co/datasets/HuggingFaceFW/fineweb-edu
- MiniLM reranker model card | https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2
- Qwen3 embedding model card | https://huggingface.co/Qwen/Qwen3-Embedding-0.6B
- GPT-3 paper | https://arxiv.org/abs/2005.14165
- GPT-2 repository | https://github.com/openai/gpt-2
- Rotary position embedding paper | https://arxiv.org/abs/2104.09864
- RMSNorm paper | https://arxiv.org/abs/1910.07467
- GLU variants paper (SwiGLU) | https://arxiv.org/abs/2002.05202
- Grouped-query attention paper | https://arxiv.org/abs/2305.13245
- Mistral 7B paper | https://arxiv.org/abs/2310.06825
- Mixtral paper | https://arxiv.org/abs/2401.04088
- Gemma 3 report | https://arxiv.org/abs/2503.19786
- DeepSeek-V3 model card | https://huggingface.co/deepseek-ai/DeepSeek-V3
- Llama 3 paper | https://arxiv.org/abs/2407.21783
- Llama 3.1 8B config, public copy | https://huggingface.co/unsloth/Meta-Llama-3.1-8B
- Chinchilla scaling paper | https://arxiv.org/abs/2203.15556
- InstructGPT paper | https://arxiv.org/abs/2203.02155
- DPO paper | https://arxiv.org/abs/2305.18290
- DeepSeek-R1 paper | https://arxiv.org/abs/2501.12948
- LoRA paper | https://arxiv.org/abs/2106.09685
- ZeRO paper | https://arxiv.org/abs/1910.02054
- PyTorch FSDP tutorial | https://docs.pytorch.org/tutorials/intermediate/FSDP_tutorial.html
- PagedAttention and vLLM paper | https://arxiv.org/abs/2309.06180
- vLLM docs: optimization and tuning | https://docs.vllm.ai/en/latest/configuration/optimization/
- vLLM docs: parallelism and scaling | https://docs.vllm.ai/en/latest/serving/parallelism_scaling/
- vLLM docs: prefix caching | https://docs.vllm.ai/en/latest/design/prefix_caching/
- vLLM docs: disaggregated prefill | https://docs.vllm.ai/en/latest/features/disagg_prefill/
- vLLM docs: speculative decoding | https://docs.vllm.ai/en/latest/features/speculative_decoding/
- vLLM docs: metrics | https://docs.vllm.ai/en/latest/usage/metrics/
- Sarathi-Serve paper (chunked prefill) | https://arxiv.org/abs/2403.02310
- DistServe paper (separate prefill and decode) | https://arxiv.org/abs/2401.09670
- Speculative decoding paper | https://arxiv.org/abs/2211.17192
- DeepSeek inference system overview | https://github.com/deepseek-ai/open-infra-index
- Character.AI: optimizing inference | https://blog.character.ai/optimizing-ai-inference-at-character-ai-2/
- Roblox: BERT at one billion requests a day | https://blog.roblox.com/2020/05/scaled-bert-serve-1-billion-daily-requests-cpus/
- Google: BERT in Search | https://blog.google/products/search/search-language-understanding-bert/
- AdamW paper (decoupled weight decay) | https://arxiv.org/abs/1711.05101
- Hugging Face: fixing gradient accumulation | https://huggingface.co/blog/gradient_accumulation
- FlashAttention paper | https://arxiv.org/abs/2205.14135
- NVIDIA H100 data sheet page | https://www.nvidia.com/en-us/data-center/h100/
- DeepSeek-V3 technical report | https://arxiv.org/abs/2412.19437
- Qwen3-30B-A3B model card | https://huggingface.co/Qwen/Qwen3-30B-A3B
- vLLM docs: quantization | https://docs.vllm.ai/en/latest/features/quantization/
- GPTQ paper | https://arxiv.org/abs/2210.17323
- AWQ paper | https://arxiv.org/abs/2306.00978
- Mooncake paper | https://arxiv.org/abs/2407.00079
- Mistral AI: debugging a memory leak in vLLM | https://mistral.ai/news/debugging-memory-leak-in-vllm
