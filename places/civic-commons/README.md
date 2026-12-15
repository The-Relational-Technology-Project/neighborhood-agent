# Civic Commons: notes for Commons Knowy

A Knowy for the Civic Commons. Same code as the neighborhood agent; the "place" is the shared library.

- `place.md`: name, voice, what it cares about.
- `behavior.md`: how it answers and how it takes contributions. Used in place of the neighborhood behavior because `agent.yml` is present.
- `agent.yml`: home page words, menu, log topics, and where contributions go.
- `sources.yml`: what it reads. One live source, the commons database.
- `people.yml`, `resources.yml`: who and what it may point to.
- `corrections/`, `suggestions/`: reviewed fixes and suggested sources.

Run it from the code repo:

```bash
DATA_REPO=places/civic-commons COMMONS_ANON_KEY=<the commons publishable key> npm run dev
```

This folder sits in the code repo for now. To deploy on Vercel it needs to be its own repo, because the server reads a data repo from its root.
