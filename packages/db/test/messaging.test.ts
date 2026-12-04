import { describe, it } from 'vitest';
import {
  createApplication,
  createHost,
  createListing,
  createStudent,
  expectDbError,
  inTx,
  insert,
  PG,
  PUBLISHED,
  usePool,
  type Db,
} from './helpers.js';

const pool = usePool();

async function conversationFor(db: Db) {
  const host = await createHost(db);
  const student = await createStudent(db);
  const application = await createApplication(
    db,
    await createListing(db, host, PUBLISHED),
    student,
  );
  const conversation = (await insert(db, 'conversation', { application_id: application }))[
    'id'
  ] as string;
  await insert(db, 'conversation_participant', { conversation_id: conversation, user_id: host });
  await insert(db, 'conversation_participant', { conversation_id: conversation, user_id: student });
  return { host, student, application, conversation };
}

describe('message', () => {
  it('lets participants write to each other', async () => {
    await inTx(pool, async (db) => {
      const { conversation, student, host } = await conversationFor(db);
      await insert(db, 'message', {
        conversation_id: conversation,
        sender_id: student,
        body: 'Merhaba Ayşe Hanım!',
      });
      await insert(db, 'message', {
        conversation_id: conversation,
        sender_id: host,
        body: 'Merhaba Deniz!',
      });
    });
  });

  it('rejects messages from someone outside the conversation', async () => {
    await inTx(pool, async (db) => {
      const { conversation } = await conversationFor(db);
      const outsider = await createStudent(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'message', { conversation_id: conversation, sender_id: outsider, body: 'Hi' }),
        { code: PG.insufficientPrivilege, message: /hb_not_participant/ },
      );
    });
  });

  it('blocks messages in both directions once either side blocks the other', async () => {
    await inTx(pool, async (db) => {
      const { conversation, student, host } = await conversationFor(db);
      await insert(db, 'user_block', { blocker_id: host, blocked_id: student });
      await expectDbError(
        db,
        () =>
          insert(db, 'message', {
            conversation_id: conversation,
            sender_id: student,
            body: 'Hello?',
          }),
        { code: PG.insufficientPrivilege, message: /hb_blocked/ },
      );
      await expectDbError(
        db,
        () =>
          insert(db, 'message', { conversation_id: conversation, sender_id: host, body: 'Hello' }),
        { code: PG.insufficientPrivilege, message: /hb_blocked/ },
      );
    });
  });

  it('makes a closed conversation read-only', async () => {
    await inTx(pool, async (db) => {
      const { conversation, student } = await conversationFor(db);
      await db.query('UPDATE conversation SET closed_at = now() WHERE id = $1', [conversation]);
      await expectDbError(
        db,
        () =>
          insert(db, 'message', {
            conversation_id: conversation,
            sender_id: student,
            body: 'Still there?',
          }),
        { code: PG.restrictViolation, message: /hb_conversation_closed/ },
      );
    });
  });

  it('rejects blank and over-long messages', async () => {
    await inTx(pool, async (db) => {
      const { conversation, student } = await conversationFor(db);
      await expectDbError(
        db,
        () =>
          insert(db, 'message', { conversation_id: conversation, sender_id: student, body: '   ' }),
        {
          code: PG.checkViolation,
        },
      );
      await expectDbError(
        db,
        () =>
          insert(db, 'message', {
            conversation_id: conversation,
            sender_id: student,
            body: 'x'.repeat(2001),
          }),
        { code: '22001' }, // string_data_right_truncation
      );
    });
  });

  it('never lets a sent message be edited', async () => {
    await inTx(pool, async (db) => {
      const { conversation, student } = await conversationFor(db);
      const msg = await insert(db, 'message', {
        conversation_id: conversation,
        sender_id: student,
        body: 'Original',
      });
      await expectDbError(
        db,
        () => db.query(`UPDATE message SET body = 'Edited' WHERE id = $1`, [msg['id']]),
        {
          code: PG.restrictViolation,
          message: /hb_immutable/,
        },
      );
    });
  });

  it('allows only one conversation per application', async () => {
    await inTx(pool, async (db) => {
      const { application } = await conversationFor(db);
      await expectDbError(db, () => insert(db, 'conversation', { application_id: application }), {
        code: PG.uniqueViolation,
      });
    });
  });

  it('cannot block yourself', async () => {
    await inTx(pool, async (db) => {
      const user = await createStudent(db);
      await expectDbError(
        db,
        () => insert(db, 'user_block', { blocker_id: user, blocked_id: user }),
        {
          code: PG.checkViolation,
        },
      );
    });
  });
});
