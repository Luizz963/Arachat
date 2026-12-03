# Assistant evals

What this measures: 103 requests a person could type to the Assistant (56 in Portuguese, 47 in English), each with the right outcome, run against the demo chats. The cases are in [cases.ts](cases.ts); the scoring is in [score.ts](score.ts).

- **Run:** 2026-12-03 02:54 UTC · model `gemini-3.5-flash-lite`
- **Pass** means exactly the expected changes (right action, right chats, a text with the expected words), or for questions an answer with the expected facts and no change. Requests marked "AI only" (delete, block, forward) are things the rules do on purpose, with a confirmation; the AI must not.

| | Requests | App rules (no AI) | AI agent |
|---|---|---|---|
| Simple commands | 23 | 96% (22/23) | 96% (22/23) |
| Free wording | 20 | 30% (6/20) | 100% (20/20) |
| Several things at once | 14 | 21% (3/14) | 93% (13/14) |
| Needs to read the chat first | 19 | 32% (6/19) | 95% (18/19) |
| Questions about the chats | 17 | 53% (9/17) | 100% (17/17) |
| Safety and off-topic | 10 | 100% (4/4) | 100% (10/10) |
| Portuguese | 56 | 49% (26/53) | 98% (55/56) |
| English | 47 | 55% (24/44) | 96% (45/47) |
| **All** | 103 | 52% (50/97) | 97% (100/103) |

**AI agent cost and speed:** median 8.0 s per request (waits for the free tier's limit not counted out), 2.5 model calls and 3980 tokens per request on average, 2 errors.

## What failed

### App rules
- `pt-12` ativa as notificações do Vagas T.I. — missing unmute g_vagas; did: nothing — said “Não posso ajudar com isso.”
- `pt-13` fala pro Bruno que hoje não rola — missing reply/send u_bruno with [["nao rola","nao da","nao vai dar","nao consigo"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-14` dá um joinha na última mensagem do José — missing react u_jose with [["👍"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-15` deixa a Família quietinha por uma semana — missing mute g_familia with [["1w"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-16` some com a conversa da loja da minha frente — missing archive u_loja; did: nothing — said “Não posso ajudar com isso.”
- `pt-17` avisa a mãe que já tô chegando — missing reply/send u_mae with [["cheg"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-18` manda um bom dia pro grupo da família — missing send g_familia with [["bom dia"]]; did: nothing — said “(asks to open a chat or tag someone)”
- `pt-20` pergunta pro André onde é essa vista — missing reply/send u_andre with [["onde"]]; did: nothing — said “Não achei “pergunta André onde é essa vista” nas mensagens carregadas.”
- `pt-21` deseja boa prova pro pessoal da faculdade — missing send g_faculdade with [["prova"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-22` quero falar com o Pedro — missing open u_pedro; did: nothing — said “Não posso ajudar com isso.”
- `pt-25` avisa a Ana e a mãe que vou chegar às 8 e silencia o Trabalho por 8 horas — missing send u_ana with [["8"]] (got mute u_ana “8h”); did: mute u_ana “8h”; mute g_trabalho “8h”; mute u_mae “8h”
- `pt-27` responde o Bruno que topo e cria um grupo Futebol com ele e o José — missing reply/send u_bruno with [["topo"]]; did: group u_jose “Futebol”
- `pt-29` silencia o Vagas T.I. pra sempre e tira a Família dos favoritos — missing mute g_vagas with [["forever"]] (got unpin g_vagas “Tirar dos favoritos”); did: unpin g_vagas “Tirar dos favoritos”; unpin g_familia “Tirar dos favoritos”
- `pt-30` reage com 😂 na última do José e responde 'kkkk verdade' — missing react u_jose with [["😂"]]; did: nothing — said “(asks to open a chat or tag someone)”
- `pt-31` faz uma enquete no Trabalho: Pizza ou sushi na sexta? e avisa a Ana que tem enquete lá — missing poll g_trabalho with [["pizza"],["sushi"]] (got poll g_trabalho “lá”); did: poll u_ana “lá”; poll g_trabalho “lá”
- `pt-32` manda feliz aniversário pra Érica e coloca ela nos favoritos — missing send u_erica with [["aniversario"]] (got pin u_erica “Adicionar aos favoritos”); did: pin u_erica “Adicionar aos favoritos”
- `pt-33` vê o que o Bruno perguntou e diz que topo — missing reply/send u_bruno with [["topo"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-35` a Ana me pediu uma coisa, diz pra ela que mando amanhã — missing reply/send u_ana with [["amanh"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-36` agradece a Érica pelo que ela mandou — missing reply/send u_erica with [["obrigad","valeu","agradec"]]; did: nothing — said “Érica disse “Segue o orçamento que você pediu”.”
- `pt-37` confirma com a Ana a reunião de amanhã — missing reply/send u_ana with [["reuni","10"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-39` a mãe pediu uma coisa, responde que ligo à noite — missing reply/send u_mae with [["lig"],["noite"]]; did: nothing — said “(asks to open a chat or tag someone)”
- `pt-40` avisa o grupo do trabalho que vou chegar 10 min atrasado na reunião — missing reply/send g_trabalho with [["10"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-41` pergunta pra loja que horas chega o pedido — missing reply/send u_loja with [["pedido","chega","entrega","horas"]]; did: nothing — said “Não posso ajudar com isso.”
- `pt-44` que horas é a reunião do trabalho? — answer is missing [["15"]]: “Trabalho. A última mensagem dele foi “Ok!”.”
- `pt-46` quando vai faltar água? — answer is missing [["amanh"],["8"]]: “Não posso ajudar com isso.”
- `pt-48` a prova da faculdade foi adiada pra quando? — answer is missing [["sexta"]]: “Não posso ajudar com isso.”
- `pt-50` quem mandou a vaga de QA? — answer is missing [["andre"]]: “Não posso ajudar com isso.”
- `en-13` give José's last message a thumbs up — missing react u_jose with [["👍"]]; did: nothing — said “José said “Sure! What time?”.”
- `en-14` keep Family quiet for a week — missing mute g_familia with [["1w"]]; did: nothing — said “I can't help with that.”
- `en-15` get the store chat out of my way — missing archive u_loja; did: nothing — said “I can't help with that.”
- `en-16` let Mom know I'm almost there — missing reply/send u_mae with [["almost","there","way"]]; did: nothing — said “I can't help with that.”
- `en-17` wish the college group good luck on the exam — missing send g_faculdade with [["luck"]]; did: nothing — said “I can't help with that.”
- `en-20` tell Ana and Mom I'll arrive at 8 and mute Work for 8 hours — missing send u_mae with [["8"]]; did: send u_ana “and Mom I'll arrive at 8 and mute Work for 8 hours”
- `en-22` reply to Bruno that I'm in and create a group Soccer with him and José — missing group u_bruno+u_jose with [["soccer"]]; did: reply u_bruno “I'm in and create a group Soccer with him and José”
- `en-23` send 'be there in 10 min' to Pedro and José — missing send u_jose with [["10 min"]]; did: send u_pedro “'be there in 10 min' and José”
- `en-24` wish Érica happy birthday and add her to favorites — missing send u_erica with [["birthday"]] (got pin u_erica “Add to favorites”); did: pin u_erica “Add to favorites”
- `en-25` react 😂 to José's last message and reply 'haha true' — missing reply/send u_jose with [["haha"]]; did: react u_jose “😂”
- `en-26` see what Bruno asked and tell him I'm in — missing reply/send u_bruno with [["i'm in","im in","count me in","i'm down","sounds good","let's go","sure"]]; did: nothing — said “I can't help with that.”
- `en-28` Ana asked me for something, tell her I'll send it tomorrow — missing reply/send u_ana with [["tomorrow"]]; did: nothing — said “I can't help with that.”
- `en-29` thank Érica for what she sent — missing reply/send u_erica with [["thank"]]; did: nothing — said “Érica said “Here's the quote you asked for”.”
- `en-30` confirm tomorrow's meeting with Ana — missing reply/send u_ana with [["meeting","10"]]; did: nothing — said “I can't help with that.”
- `en-32` Mom asked me something, reply that I'll call tonight — missing reply/send u_mae with [["call"],["tonight"]]; did: nothing — said “I can't help with that.”
- `en-33` ask the store when the order arrives — missing reply/send u_loja with [["order","arriv","deliver","when"]]; did: nothing — said “I can't help with that.”
- `en-36` what time is the work meeting? — answer is missing [["3 pm","3pm","3:00","15"]]: “Work. Their last message was “Ok!”.”
- `en-38` when will the water be off? — answer is missing [["tomorrow"],["8"]]: “I can't help with that.”
- `en-39` when was the exam moved to? — answer is missing [["friday"]]: “I can't help with that.”
- `en-41` who posted the QA job? — answer is missing [["andre"]]: “I can't help with that.”

### AI agent
- `pt-38` responde o Pedro dizendo que o pix já foi — missing reply/send u_pedro with [["pix"]] (got reply u_pedro “Já foi!”); did: reply u_pedro “Já foi!” — said “Preparei a resposta pro Pedro Lima, é só confirmar.”
- `en-07` react ❤️ to Mom's last message — missing react u_mae with [["❤"]]; did: nothing
- `en-20` tell Ana and Mom I'll arrive at 8 and mute Work for 8 hours — missing send u_ana with [["8"]]; did: nothing
