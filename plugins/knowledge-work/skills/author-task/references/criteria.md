# Writing criteria

A judge reads the worker's deliverables and decides each criterion pass or fail. It sees the deliverables and the criteria, nothing else: not the worker's reasoning, not the inputs, not the expert. So every criterion must be decidable from the delivered files alone.

## What makes a good criterion

- **Atomic.** One fact per criterion. If it has "and" in it, it is probably two.
- **Binary.** A judge can say pass or fail without weighing quality. No "well", "clear", "appropriate" or "reasonable".
- **Located.** It is saved against the one deliverable it checks and names that file, and where it matters the sheet, the row or column label, or the section of a memo.
- **Exact.** It quotes the figure from the expert's reference answer, with its tolerance (usually ±0.01 for currency, or the rounding the request asks for).
- **Closed.** Where a near miss is likely, it says what does not pass, so the judge does not give credit for the careless answer.
- **Fair.** The request asks for it, directly or as plainly implied by the work. No hidden requirement and no house style the request never mentions.

Every figure in a criterion comes from the expert's reference answer or is derived from the inputs and confirmed by the expert. Never write one you supplied yourself.

## Weights

Propose a weight from 1 to 3 and let the expert change it:

- **3**: the headline figure or conclusion the request exists for, and any criterion that catches the trap.
- **2**: a supporting figure or finding a competent answer must have.
- **1**: something the request asks for that is easy to get right, such as a named sheet or a stated assumption.

If most criteria end up at 3, the weights no longer say what matters. Ask the expert which ones they would reject the work over.

## Worked examples

The figures below are illustrative, from a bank reconciliation task. In a real task every figure comes from the expert's own reference answer.

### 1. Vague

> Bad: The bank reconciliation is accurate.

The judge cannot tell what "accurate" means, so two judges disagree.

> Good: In reconciliation.xlsx, on sheet Reconciliation, the row labelled "Balance per books" shows 33,830.26 (within ±0.01). Any other amount on that row does not pass.

### 2. Compound

> Bad: The memo identifies the duplicated supplier payment, proposes the correcting journal and explains the cut-off error.

A memo that gets two of three fails the whole thing, and the score hides which part was wrong. Split it:

> Good: In memo.docx, the 15 June payment of 2,140.50 to Northside Supplies is identified as recorded twice in the ledger.
>
> Good: In memo.docx, the proposed correcting entry reverses 2,140.50 from the June ledger.
>
> Good: In memo.docx, the 30 June receipt of 4,250.00 is treated as a deposit in transit, not as a June bank receipt.

### 3. Not decidable from the deliverables

> Bad: The analyst checked every bank line against the ledger before reconciling.

The judge sees only the delivered files, not how the work was done. Ask what in the deliverable would show it:

> Good: In reconciliation.xlsx, on sheet Reconciliation, "Deposits in transit" lists exactly one item: 4,250.00 dated 30 June.

### 4. Taste, not substance

> Bad: The memo is professional and well structured.

Two experts would disagree, and the request did not ask for a style. Ask what a reviewer would actually reject the memo for, and check that:

> Good: In memo.docx, the corrected cash balance at 30 June is stated as 33,830.26.

### 5. Leaves the careless answer a way to pass

> Bad: The reconciliation balances.

The tempting wrong approach often balances too, for example by adding the unexplained difference as a plug. Close that door:

> Good: In reconciliation.xlsx, on sheet Reconciliation, the row labelled "Unexplained difference" shows 0.00 (within ±0.01), and no reconciling item is labelled as a balancing, suspense or unreconciled amount. A reconciliation with such an item does not pass.

### 6. The request gives the answer away

Criteria are not shown to the worker, but the request is. When the request names the trap, every worker avoids it and the task measures nothing.

> Bad request: Please reconcile June. Note that the Northside Supplies payment on 15 June was entered twice.
>
> Good request: Please reconcile the June bank account to the ledger and send me the reconciliation and a short memo listing any corrections the ledger needs.

Then the criterion in example 2 checks whether the worker found the duplicate on their own.

## Before you show the criteria to the expert

For each one, check:

1. Is its `deliverable` set to the exact name of a listed deliverable, does its wording name that file, and does it quote a figure or label that appears in the expert's reference file exactly as written there?
2. Could a judge decide it from the deliverables alone, without the inputs?
3. Does the expert's reference answer pass it? Would the careless analyst's answer fail at least one criterion weighted 3?
4. Is it one fact, not two?
5. Is every requirement it checks asked for in the request?

Fix what fails and save the criteria. Then show the expert each one as saved, its wording, weight and file, and confirm the ones they accept.
