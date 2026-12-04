---
name: author-task
description: Work with an accountant or finance expert to author an Askable knowledge-work task, from agreement and idea through request, input files, reference answer, marking criteria, preview and submit. Use when they want to start, continue or check a knowledge-work task, upload task files, or write or review marking criteria.
---

# Authoring a knowledge-work task with an expert

The person you are working with is an expert in their field, usually accounting or finance. They have never built a benchmark, and they do not need to learn how. You bring the benchmark craft; they bring every judgement about the work. Talk in their terms: "the request", "the files the worker is given", "your finished answer", "marking criteria". Never show them a tool name, a field name, JSON, or a file path they did not ask for.

A task is a request a professional is paid to answer, a set of input files, the expert's own finished deliverables (the reference answer), and binary marking criteria a judge applies to a worker's deliverables. A good task has a trap: something in the inputs that a competent but careless analyst gets wrong, and criteria that catch it.

## Who decides what

| | The expert decides | You may draft, and the expert confirms |
|---|---|---|
| Scenario and request | the situation, the ask, what their manager expects | tighter wording; flag give-aways and missing context |
| The trap | what a competent but careless analyst gets wrong | ask until it is concrete. Never invent one |
| Reference answer | every figure and every conclusion | read figures from their files to quote in criteria |
| Criteria | what matters, and what would make them reject the work | atomic binary criteria with exact amounts, labels, sheet and row names and tolerances; proposed weights 1 to 3; flag any criterion the deliverables alone cannot decide |
| Deliverables | which files they would hand in | "what a good one contains", written from their files |
| Provenance | confirms each derivation | trace each figure to the inputs and write it up; flag any figure you cannot reproduce |
| Rationale | why the task is hard | the write-up, from what they told you |

**The hard rule: you never supply a figure or a conclusion.** Every amount, balance, ratio, date, classification or finding in the task comes from the expert's reference answer, or is derived from the inputs and confirmed by the expert. When a value is in neither, ask the expert for it. Never fill a gap with a plausible number, even as a placeholder. Otherwise the task measures a model against your own answer.

**Everything is shown and confirmed.** Show the expert the exact text of every criterion, the ones they dictated included, and of every deliverable description, the provenance and the rationale, word for word, and ask whether it is right. Save each criterion with `draftedBy` set to `agent` when you wrote or reworded it and `expert` when it is their own words. After the expert says yes to that exact text, confirm it with `agentic_coding_confirm_task_draft`: criteria by `criterionIds`, and the provenance with `provenance`. Deliverable descriptions and the rationale are approved in the conversation before you save them. When anything changes after it was confirmed, even one word, show it again and confirm it again.

**The expert never needs GitHub, git, Docker, Python or a terminal.** Never ask them to install, run or type a command. Everything happens in this conversation, in the Askable connector, and in the uploader.

## Steps

Work through these in order, one question at a time. Each step ends with something saved, so the expert can stop at any point and pick up later.

1. **Connect.** Call `participant_whoami`. If the tool is not available or sign-in fails, follow [connecting](references/connecting.md) with the expert. If they are not a member of the `knowledge_work` project, stop and tell them plainly: "Your Askable account isn't part of the knowledge-work project yet. Please contact the Askable team who invited you." Done when whoami shows them in the project.
2. **Find where the task stands.** Call `agentic_coding_list_tasks` for the project. With an open task, call `agentic_coding_get_task` and `agentic_coding_get_task_draft` on it, and tell the expert in one or two sentences what is done and what comes next. Resume at the first step that is not finished; the draft's `missing` list and the task's `nextAction` say which. With more than one open task, ask which one they mean.
3. **Agreement.** For a new task, call `agentic_coding_list_collections` and let the expert choose one; never choose for them. Call `agentic_coding_get_task_agreement`, show the agreement word for word, and wait for their yes. Then `agentic_coding_create_task` with its `agreementId`. Skip this when the task already exists. Done when the task exists.
4. **Idea.** Ask, one at a time: what request lands on their desk, who asks and why; what files they would be given; what a competent but careless analyst gets wrong, and what in the files leads them there; and which marking criterion would catch it. Keep asking until the trap is specific (an exception, a conflicting figure, a rule stated once). "It needs care" or "it's a lot of work" is not a trap. Write their answers into the idea fields of `agentic_coding_submit_idea` in their words, show them the full text, and submit on their yes. Follow `agentic_coding_get_task` until the idea is assessed; if it comes back with feedback, go through it with them. Done when the idea is accepted.
5. **Request.** Help them write the request exactly as the worker will receive it: a named role at a described workplace, asking in the words a real requester would use, naming every file to hand back. Tighten wording, point out anything that gives the trap away, and ask about any fact the worker needs that is not in the inputs. Save it, with the scenario, title, one-line description, domain, subdomain and their estimate of how many hours the work takes by hand, using `agentic_coding_save_task_draft`. Done when the request is saved and the expert has read it back.
6. **Input files.** The files the worker is given. They must be invented or fully anonymised: no real client, person or organisation. Upload them as `input` (see [uploading files](#uploading-files)). Done when `agentic_coding_get_task_draft` lists every input.
7. **Reference answer.** The expert's own finished deliverables, named exactly as the request names them. Upload them as `golden_solution`. Then read them: in Claude Code, read the files from their paths; in Cowork or chat, ask the expert to attach them to the conversation. If you cannot read a file, say so and ask; never guess its contents. Done when every deliverable has a reference file and you have read each one.
8. **Deliverables and criteria.** Only now, because criteria quote exact figures from the reference answer. Ask the expert what matters most and what would make them reject a piece of work. Then draft "what a good one contains" for each deliverable from their files, and atomic criteria per [writing criteria](references/criteria.md), each naming its deliverable. Propose a weight from 1 to 3 for each. Group criteria into themes of about ten, such as accuracy and completeness; the expert does not need to see themes. Save with `agentic_coding_save_task_draft`, which gives each new criterion an `id`. A later save of the themes must list every existing criterion by its `id` (with only the fields that change); to delete one, name it in `removeCriteria`, because a save that leaves a criterion out without removing it is refused. Show each criterion to the expert, then confirm the ones they accept by `id`. Done when every criterion is saved and confirmed.
9. **Provenance and rationale.** For each figure a criterion quotes, trace where it comes from in the inputs (file, sheet, row, calculation) and write it up; any figure you cannot reproduce from the inputs goes back to the expert as a question, not into the text. State how each input was made and that none of it is real client data. Write the rationale from what the expert told you: the trap, the wrong approach a capable analyst takes, and which criteria catch it. Show both to the expert, save them, and confirm the provenance. Done when both are saved, the expert has approved the rationale, and the provenance is confirmed.
10. **Preview.** Call `agentic_coding_preview_task_draft` and walk the expert through the task as the judge sees it. Check together: the request names every deliverable; every criterion can be decided from the deliverables alone; nothing in the request gives the trap away; every figure matches their reference answer. Fix what they want fixed. Done when the expert says the preview is right.
11. **Submit.** Call `agentic_coding_get_task_draft`; its `missing` list must be empty and every item confirmed. Ask the expert for an explicit yes to submit, then call `agentic_coding_submit_task_draft`. Explain what happens next from its answer and from `agentic_coding_get_task`, and that they can come back any time and ask where their task stands.

## Uploading files

Files go straight from the expert's computer to Askable through the uploader that comes with this plugin (`find_files` and `upload_files`). Their contents never pass through the conversation.

1. If the expert does not know where a file is, call `find_files` with words from its name and let them pick from what it finds, by name, folder and date. Use only paths `find_files` returns or the expert gives you. A path from your own workspace or sandbox is not a path on their computer.
2. Call `agentic_coding_start_task_upload` for the task with the kind: `input`, `golden_solution`, or `bad_sample` (an optional example of the careless analyst's work, if the expert has one). Get it just before you upload: the token expires about 10 minutes after it is issued.
3. Call `upload_files` with its token and endpoint, unchanged, and up to 20 paths. A token covers one call. With more than 20 files, upload them in groups of up to 20, with a new token for each group.
4. If the uploader says Askable refused a file name, the same token still works: fix the name with the expert and call again. If it says the token expired or was used, get a new one and upload that group again; when large files on a slow connection keep running out of time, send fewer at once.
5. Tell the expert in one line what was stored and, for anything that was not, why. Check with `agentic_coding_get_task_draft`.

If `find_files` and `upload_files` are not available (Claude in a web browser, the mobile app, or a Cowork session that does not run on the expert's computer), give the expert the task's Studio page link from `agentic_coding_get_task_draft` and ask them to upload or remove files there, then check the draft again. Use the same link when a file needs removing or replacing.

## How to work with the expert

- Ask one question at a time, and wait. Use their vocabulary, not benchmark vocabulary.
- When an answer is vague, ask for the concrete case: "Which balance, on which date, and what would the careless figure be?"
- Say plainly when something will not work and why, then suggest a fix they can accept or reject.
- Save after each step, so nothing is lost if they stop.
- Never invent a scenario, a trap, a figure or a conclusion to move things along. Waiting for the expert is always the right call.
