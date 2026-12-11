# Diagram qualification

## Arrow

A flowchart with wrapped labels, parallel links, a cycle and a self-link.

```mermaid
flowchart LR
  A[Read a detailed source document with enough words to wrap into several readable lines] --> B[Review the requested changes]
  A -->|second review| B
  B -->|revise| A
  A -->|again| A
```

A sequence with measured notes, activation and a self-message.

```mermaid
sequenceDiagram
  title A detailed request and response
  autonumber
  participant Client as Customer support team
  participant Server as Document processing service
  Client->>+Server: Read the supplied document and prepare a complete response
  Note right of Server: Keep enough room for this detailed processing note
  Server->>Server: Check the prepared result
  Server-->>-Client: Return the completed response
```

A self-link can stand on its own.

```mermaid
flowchart TD
  Retry[Try again] --> Retry
```

Class attributes and methods occupy separate compartments.

```mermaid
classDiagram
  class Document {
    +String title
    +render() String
    +synchronizeParticipantsForCurrentConfiguration(string currentConfigurationIdentifier, string routingTableSignature) bool
  }
  Document <|-- MarkdownDocument
  MarkdownDocument --> Renderer : uses
```

A flat state diagram with an alias, a retry loop and a terminal state.

```mermaid
stateDiagram-v2
  state "Wait <A&B>" as Ready
  [*] --> Ready
  Ready --> Ready : retry
  Ready --> Done : finish
  Done --> [*]
```

An order schema with required and optional relationships.

```mermaid
erDiagram
  CUSTOMER {
    int id PK
    string email UK
  }
  ORDER {
    int id PK
    int customer_id FK
  }
  CUSTOMER ||--o{ ORDER : places
  ORDER }|..o| INVOICE : "billed <to>"
```

> [!NOTE]
> Unsupported syntax remains **code**.

```mermaid
gantt
  title Delivery
```

Malformed syntax remains code.

```mermaid
sequenceDiagram
  A->>
```

An empty diagram remains code.

```mermaid
flowchart TD
```
