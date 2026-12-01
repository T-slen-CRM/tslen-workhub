---
status: accepted
---

# A Task key changes when the task moves, and the old key stays an alias

Tasks get readable keys such as `WEB-42`, made of the Project key and a number that is never reused in that Project. When a task moves to another Project it takes the next number there and a new key (`APP-7` becomes `WEB-43`), and the old key keeps leading to it, for people, links and Agents alike. Project keys are unique only within a Company and can't be changed once set.

## Considered Options

- **The key stays with the task forever.** Rejected: `APP-7` sitting in Project WEB tells readers and Agents the wrong Project, and the number space of APP would have holes owned by other Projects.
- **Changeable Project keys.** Rejected: every key ever shared in chat, commits or agent memory would break, or we would have to keep aliases for whole Projects as well.

## Consequences

- Looking up a task by key has to check aliases as well as current keys, and an alias must never be reissued.
- Two Companies can both have `WEB-42`; a key only means something inside one Company.
- A generated key that is corrected once keeps its old key as an alias for that Project, so its Task keys keep resolving and the old key is never given to another Project of the Company.
