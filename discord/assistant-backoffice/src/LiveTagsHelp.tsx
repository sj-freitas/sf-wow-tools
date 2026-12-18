import { useState } from 'react';
import { Drawer } from './Drawer';
import { HelpCircleIcon } from './Icons';

/**
 * The help about live tags in a message's text (`{{reactions …}}`, `{{roster …}}`, `{{link …}}`): a
 * link that opens it in a drawer, over the form (opening it in the form would push the messages
 * down).
 */
export function LiveTagsHelp() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="syntax-help-button"
        title="Show who reacted to a message inside this post"
        onClick={() => setOpen(true)}
      >
        <HelpCircleIcon /> Show who reacted (live tags)
      </button>
      {open && (
        <Drawer title="Show who reacted (live tags)" onClose={() => setOpen(false)}>
          <LiveTagsText />
        </Drawer>
      )}
    </>
  );
}

function LiveTagsText() {
  return (
    <div className="syntax-help">
      <h5>What it does</h5>
      <p>
        Put a tag in a message's text and the bot replaces it with the people who reacted to a
        message, then keeps it up to date (within a minute of a reaction changing).
      </p>
      <pre className="md-code">
        {'Signed up: {{reactions sourcePost=123456789012345678 emoji=👍}}'}
      </pre>

      <h5>The options</h5>
      <table className="syntax-table">
        <tbody>
          <tr>
            <th>
              <code>sourcePost</code>
            </th>
            <td>
              The message to read. Use its <strong>message id</strong> (Discord: right-click the
              message → Copy Message ID), or its <strong>link</strong> (Copy Message Link), or the{' '}
              <strong>name</strong> of a scheduled post. Leave it out to read this post.
            </td>
          </tr>
          <tr>
            <th>
              <code>part</code>
            </th>
            <td>
              For a post with several messages: which one to read, counting from 1 (
              <code>part=2</code>). Left out, a tag reads the message it is written in, or the first
              message of another post.
            </td>
          </tr>
          <tr>
            <th>
              <code>emoji</code>
            </th>
            <td>
              Which reaction to list: 👍, or a server emoji as <code>&lt;:name:id&gt;</code>.
            </td>
          </tr>
          <tr>
            <th>
              <code>show</code>
            </th>
            <td>
              What to write, as a JavaScript expression (see below). Leave it out to list the names.
              Put it in quotes when it has spaces.
            </td>
          </tr>
        </tbody>
      </table>

      <h5>
        What <code>show</code> can use: <code>reactions</code>
      </h5>
      <p>
        <code>reactions</code> is a <strong>list</strong> (an array) with one entry for each person
        who reacted. Each entry is an <strong>object</strong> with these fields:
      </p>
      <table className="syntax-table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Type</th>
            <th>What it is</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>id</code>
            </td>
            <td>text</td>
            <td>Their Discord user id.</td>
          </tr>
          <tr>
            <td>
              <code>tag</code>
            </td>
            <td>text</td>
            <td>A mention of them, like @Ana. Nobody gets pinged.</td>
          </tr>
          <tr>
            <td>
              <code>name</code>
            </td>
            <td>text</td>
            <td>Their Discord name.</td>
          </tr>
          <tr>
            <td>
              <code>displayName</code>
            </td>
            <td>text</td>
            <td>Their nickname in the message's server (their Discord name if none).</td>
          </tr>
          <tr>
            <td>
              <code>characters</code>
            </td>
            <td>list of objects</td>
            <td>
              Their characters in the guild, main first (an empty list if they have none). Each one
              is described below.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        Each entry of <code>characters</code> is an <strong>object</strong> too:
      </p>
      <table className="syntax-table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Type</th>
            <th>What it is</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>name</code>
            </td>
            <td>text</td>
            <td>The character's name, like Merric Stone.</td>
          </tr>
          <tr>
            <td>
              <code>firstName</code>, <code>lastName</code>
            </td>
            <td>text</td>
            <td>The two parts of the name (the last name is empty if there is none).</td>
          </tr>
          <tr>
            <td>
              <code>attributes</code>
            </td>
            <td>list of text</td>
            <td>
              The guild attributes it has, A–Z (like <code>['Main', 'Switcher']</code>; empty when
              none). There is no built-in main: a guild gives its mains an attribute for it.
            </td>
          </tr>
          <tr>
            <td>
              <code>class</code>
            </td>
            <td>text</td>
            <td>Their class, like Warrior.</td>
          </tr>
          <tr>
            <td>
              <code>race</code>
            </td>
            <td>text</td>
            <td>Their race, like Human.</td>
          </tr>
          <tr>
            <td>
              <code>roles</code>
            </td>
            <td>list of text</td>
            <td>Tank, Healer, Melee DPS and/or Ranged DPS.</td>
          </tr>
          <tr>
            <td>
              <code>mainSpec</code>
            </td>
            <td>text or null</td>
            <td>
              The one of <code>roles</code> it mainly plays in this guild, written the same way, or{' '}
              <code>null</code> when no one has set it (Officers set it on the roster). It is this
              guild's own: the same character can be another guild's healer.
            </td>
          </tr>
          <tr>
            <td>
              <code>level</code>
            </td>
            <td>number</td>
            <td>Their level.</td>
          </tr>
          <tr>
            <td>
              <code>classIcon</code>
            </td>
            <td>text</td>
            <td>
              The class’s icon, ready to put in the post (Discord shows it as the picture), e.g.{' '}
              <code>{'`${c.classIcon} ${c.name}`'}</code>. Empty when there is none.
            </td>
          </tr>
          <tr>
            <td>
              <code>roleIcons</code>
            </td>
            <td>list of text</td>
            <td>
              Each role’s icon the same way, in the order of <code>roles</code>, e.g.{' '}
              <code>{"c.roleIcons.join('')"}</code>.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        The result can be text or a list (a list is joined with commas). Put the expression in
        quotes: <code>show="…"</code>.
      </p>

      <h5>Examples</h5>
      <table className="syntax-table">
        <tbody>
          <tr>
            <td>
              <code>show="reactions.length"</code>
            </td>
            <td>How many: 3</td>
          </tr>
          <tr>
            <td>
              <code>show="reactions.map(r =&gt; r.tag)"</code>
            </td>
            <td>Mentions: @Ana, @Bruno</td>
          </tr>
          <tr>
            <td>
              <code>
                show="reactions.map(r =&gt; (r.characters.find(c =&gt;
                c.attributes.includes('Main')) || r).name)"
              </code>
            </td>
            <td>
              Each person's character with the guild's "Main" attribute, or their Discord name if
              they have none
            </td>
          </tr>
          <tr>
            <td>
              <code>
                show="reactions.flatMap(r =&gt; r.characters).filter(c =&gt;
                c.roles.includes('Tank')).map(c =&gt; c.name)"
              </code>
            </td>
            <td>Every tank character: Merric Stone, Olga</td>
          </tr>
          <tr>
            <td>
              <code>{'show="`${reactions.length}: ${reactions.map(r => r.name)}`"'}</code>
            </td>
            <td>A count and the names: 2: Ana,Bruno</td>
          </tr>
        </tbody>
      </table>
      <h5>The guild's roster</h5>
      <p>
        <code>{'{{roster show="…"}}'}</code> works the same way, with <code>roster</code>: the list
        of every character in the guild, sorted by name. It has one option, <code>show</code> (left
        out, it lists the names), and is written again by itself when the roster changes. Each entry
        is an object with the character fields above (<code>name</code>, <code>firstName</code>,{' '}
        <code>lastName</code>, <code>attributes</code>, <code>class</code>, <code>race</code>,{' '}
        <code>roles</code>, <code>mainSpec</code>, <code>level</code>), <code>armoryLink</code> (the
        link to its armory page, or <code>null</code>), <code>shortLink</code> (a short link to its
        page on this site, ending in <code>/short?c=3Ac3b</code>) and <code>discordUser</code>: the
        Discord user who plays it, with <code>id</code>, <code>tag</code> (a mention),{' '}
        <code>name</code> (their Discord name), <code>displayName</code> (their nickname in the
        guild's main server, else the Discord name) and <code>roles</code> (the names of their
        Discord roles there, a list of text).
      </p>
      <table className="syntax-table">
        <tbody>
          <tr>
            <td>
              <code>{'{{roster show="roster.length"}}'}</code>
            </td>
            <td>How many characters: 42</td>
          </tr>
          <tr>
            <td>
              <code>
                {
                  "{{roster show=\"roster.filter(c => c.attributes.includes('Main') && c.roles.includes('Tank')).map(c => c.name)\"}}"
                }
              </code>
            </td>
            <td>Every tank with the guild's Main attribute</td>
          </tr>
          <tr>
            <td>
              <code>
                {
                  '{{roster show="roster.filter(c => c.attributes.includes(\'Switcher\')).map(c => c.name)"}}'
                }
              </code>
            </td>
            <td>Every character with the Switcher attribute</td>
          </tr>
          <tr>
            <td>
              <code>
                {'{{roster show="roster.filter(c => c.mainSpec === \'Healer\').map(c => c.name)"}}'}
              </code>
            </td>
            <td>Every character whose main spec in this guild is Healer</td>
          </tr>
          <tr>
            <td>
              <code>
                {'{{roster show="roster.filter(c => c.mainSpec === null).map(c => c.name)"}}'}
              </code>
            </td>
            <td>Characters whose main spec nobody has set yet</td>
          </tr>
          <tr>
            <td>
              <code>
                {
                  '{{roster show="roster.filter(c => c.attributes.includes(\'Main\')).map(c => `${c.classIcon} ${c.name}`)"}}'
                }
              </code>
            </td>
            <td>Every character with the Main attribute, with its class icon</td>
          </tr>
          <tr>
            <td>
              <code>
                {
                  '{{roster show="roster.filter(c => c.discordUser.roles.includes(\'Raider\')).map(c => c.name)"}}'
                }
              </code>
            </td>
            <td>Every character played by someone with the Raider role</td>
          </tr>
        </tbody>
      </table>
      <h5>A link to another post or event</h5>
      <p>
        <code>{'{{link id=… text="…"}}'}</code> becomes a link to the Discord message of one of your
        guild's posts or events. Use it to point people at the sign-up, the rules or the raid guide
        from another post. It can also be written as a Discord link to the first message,{' '}
        <code>{'[Sign up here]({link:…})'}</code>, with the id after <code>link:</code>.
      </p>
      <table className="syntax-table">
        <tbody>
          <tr>
            <th>
              <code>id</code>
            </th>
            <td>
              The post's or event's id. It is the last part of its address here (
              <code>…/posts/edit/&lt;id&gt;</code> or <code>…/signup/&lt;id&gt;</code>), and{' '}
              <strong>Try the tags</strong> lists your latest posts and events to pick from.
            </td>
          </tr>
          <tr>
            <th>
              <code>text</code>
            </th>
            <td>
              What the link says, in quotes when it has spaces. Left out, the bare link is posted,
              which Discord shows as the message it opens.
            </td>
          </tr>
          <tr>
            <th>
              <code>part</code>
            </th>
            <td>
              For a post with several messages: which one to open, counting from 1 (
              <code>part=2</code>). Left out, the first. An event has one: its sign-up post.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        Only your own guild's posts and events are linked. While the post or event is not in Discord
        (not posted yet, deleted, or the event archived), or the id is wrong, the tag is left out of
        the message entirely, text included: nobody gets a broken link. Once it is posted, the link
        appears by itself within a minute, and goes away again if it is deleted.
      </p>
      <table className="syntax-table">
        <tbody>
          <tr>
            <td>
              <code>{'Sign up {{link id=3f2a… text="here"}}'}</code>
            </td>
            <td>Sign up here (linked to the event's sign-up post)</td>
          </tr>
          <tr>
            <td>
              <code>{'Sign up [here]({link:3f2a…})'}</code>
            </td>
            <td>The same, written as a Discord link</td>
          </tr>
          <tr>
            <td>
              <code>{'{{link id=3f2a… part=2}}'}</code>
            </td>
            <td>The second message of a post, as Discord shows a message link</td>
          </tr>
        </tbody>
      </table>

      <p className="muted">
        The expression runs in a safe sandbox (no files or network) and is checked when you save. If
        you need a double quote inside it, write <code>\"</code>, or use single quotes.
      </p>
      <p className="muted">
        <strong>Try the tags</strong>, beside this help, fills a tag in from your own roster, posts
        and events and shows what the post would say, without saving or posting anything. It also
        lists the labels and Discord roles your expressions can match, and the posts and events you
        can link to.
      </p>
    </div>
  );
}
