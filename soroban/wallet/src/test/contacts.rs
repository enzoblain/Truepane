use super::*;
use serde_json::Value;

const NAMES: &str = include_str!("../../../../contracts/name-examples.json");
const ONE: i128 = 10_000_000;

fn add(fixture: &Fixture, name: &str, address: &Address) {
    let name_arg = fixture.string(name);
    let revision = fixture.client().contacts_revision();
    fixture.approve(
        "add_contact",
        (name_arg.clone(), address.clone(), revision).into_val(&fixture.env),
        &Dialog::about(&format!("Add contact {name}"), address),
    );
    fixture.client().add_contact(&name_arg, address, &revision);
}

fn refusal(fixture: &Fixture, name: &str, address: &Address) -> Option<Error> {
    let client = fixture.client();
    let result =
        client.try_add_contact(&fixture.string(name), address, &client.contacts_revision());
    result.err().and_then(Result::ok)
}

#[test]
fn shows_a_new_contact_by_name_only_after_the_delay() {
    let fixture = Fixture::new();
    let lea = Address::generate(&fixture.env);
    add(&fixture, "Lea", &lea);
    let by_name = Dialog::contact("Lea", "1.00");
    let by_address = Dialog::unknown(&lea, "1.00");
    let transfer = || fixture.transfer(&lea, ONE);

    fixture.wait(CONTACT_DELAY - 1);
    assert_eq!(fixture.check_dialog(transfer(), &by_address), Ok(()));
    assert_eq!(
        fixture.check_dialog(transfer(), &by_name),
        Err(Some(Error::WrongPayee))
    );
    fixture.wait(1);
    assert_eq!(fixture.check_dialog(transfer(), &by_name), Ok(()));
    assert_eq!(
        fixture.check_dialog(transfer(), &by_address),
        Err(Some(Error::WrongPayee))
    );
}

#[test]
fn removes_an_active_or_waiting_contact() {
    let fixture = Fixture::new();
    let lea = Address::generate(&fixture.env);
    add(&fixture, "Lea", &lea);
    for (name, address) in [("Lea", &lea), ("Karim", &fixture.karim)] {
        remove(&fixture, name, address);
    }
    assert!(fixture.client().contacts().is_empty());
    fixture.wait(CONTACT_DELAY);
    assert_eq!(
        fixture.check_dialog(fixture.transfer(&lea, ONE), &Dialog::unknown(&lea, "1.00")),
        Ok(())
    );
}

#[test]
fn needs_the_owner_to_change_contacts() {
    let fixture = Fixture::new();
    let lea = Address::generate(&fixture.env);
    let client = fixture.client();
    let revision = client.contacts_revision();
    assert!(client
        .try_add_contact(&fixture.string("Lea"), &lea, &revision)
        .is_err());
    assert!(client
        .try_remove_contact(&fixture.karim, &revision)
        .is_err());
    assert_eq!(client.contacts().len(), 1);
}

#[test]
fn keeps_contact_messages_and_payments_apart() {
    let fixture = Fixture::new();
    let lea = Address::generate(&fixture.env);
    let args = (fixture.string("Lea"), lea.clone(), 1u64).into_val(&fixture.env);
    let add = fixture.call(&fixture.wallet, "add_contact", args);
    let message = Dialog::about("Add contact Lea", &lea);
    assert_eq!(fixture.check_dialog(add.clone(), &message), Ok(()));

    // Neither the name alone nor a payment lets a contact in.
    for shown in [
        Dialog::about("Lea", &lea),
        Dialog::unknown(&lea, "1.00"),
        Dialog::about("Remove contact Lea", &lea),
        Dialog::about("Add contact Karim", &lea),
    ] {
        assert_eq!(
            fixture.check_dialog(add.clone(), &shown),
            Err(Some(Error::WrongPayee))
        );
    }
    let mut priced = message.clone();
    priced.amount = "5.00".into();
    assert_eq!(
        fixture.check_dialog(add.clone(), &priced),
        Err(Some(Error::WrongAmount))
    );
    assert_eq!(
        fixture.check_dialog(
            add,
            &Dialog::about("Add contact Lea", &Address::generate(&fixture.env))
        ),
        Err(Some(Error::WrongInstrument))
    );
    assert_eq!(
        fixture.check_dialog(fixture.transfer(&lea, ONE), &message),
        Err(Some(Error::WrongPayee))
    );
}

/// Runs contracts/name-examples.json, which the web app tests too.
#[test]
fn gives_the_shared_verdict_on_each_name() {
    let examples: Value = serde_json::from_str(NAMES).unwrap();
    let list = |key: &str| examples[key].as_array().unwrap().iter();
    let text = |value: &Value| std::string::String::from(value.as_str().unwrap());
    let fixture = Fixture::new();
    let someone = || Address::generate(&fixture.env);
    // The fixture already has the first contact, Karim.
    for contact in list("contacts").skip(1) {
        add(&fixture, &text(contact), &someone());
    }
    let count = fixture.client().contacts().len() as usize;
    assert_eq!(count, list("contacts").len());

    for name in list("accepted").map(text) {
        let address = someone();
        add(&fixture, &name, &address);
        remove(&fixture, &name, &address);
    }
    for name in list("lookalikes").map(|example| text(&example["name"])) {
        let error = refusal(&fixture, &name, &someone());
        assert_eq!(error, Some(Error::LookalikeName), "{name}");
    }
    for name in list("invalid").map(text) {
        let error = refusal(&fixture, &name, &someone());
        assert_eq!(error, Some(Error::InvalidName), "{name:?}");
    }
}

#[test]
fn refuses_known_and_unknown_addresses_and_a_full_list() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    let stranger = Address::generate(env);
    assert_eq!(
        refusal(&fixture, "Lea", &fixture.karim),
        Some(Error::KnownAddress)
    );
    assert_eq!(
        fixture
            .client()
            .try_remove_contact(&stranger, &fixture.client().contacts_revision()),
        Err(Ok(Error::UnknownContact))
    );
    env.mock_all_auths();
    // Letters that never look like another one used here.
    let letters = "abcefghjknopqrstuxyz".chars();
    let names = letters
        .flat_map(|letter| [format!("{letter}a"), format!("{letter}z")])
        .take(31);
    for name in names {
        let revision = fixture.client().contacts_revision();
        fixture
            .client()
            .add_contact(&fixture.string(&name), &Address::generate(env), &revision);
    }
    assert_eq!(
        refusal(&fixture, "Lea", &stranger),
        Some(Error::TooManyContacts)
    );
}

fn remove(fixture: &Fixture, name: &str, address: &Address) {
    let revision = fixture.client().contacts_revision();
    fixture.approve(
        "remove_contact",
        (address.clone(), revision).into_val(&fixture.env),
        &Dialog::about(&format!("Remove contact {name}"), address),
    );
    fixture.client().remove_contact(address, &revision);
}

#[test]
fn refuses_an_addition_kept_until_after_the_removal() {
    let fixture = Fixture::new();
    let client = fixture.client();
    let lea = Address::generate(&fixture.env);
    let name = fixture.string("Lea");
    let current = client.contacts_revision();
    // The page has "Add contact Lea" approved for the current revision and for
    // guesses of a later one, and keeps those approvals.
    let kept = [current, current.wrapping_add(1), current.wrapping_add(2), 3].map(|revision| {
        let args = (name.clone(), lea.clone(), revision).into_val(&fixture.env);
        let message = Dialog::about("Add contact Lea", &lea);
        let entry = fixture.entry(&fixture.wallet, "add_contact", args, &message);
        (revision, entry)
    });
    add(&fixture, "Lea", &lea);
    remove(&fixture, "Lea", &lea);

    for (revision, entry) in kept {
        fixture.env.set_auths(std::slice::from_ref(&entry));
        assert_eq!(
            client.try_add_contact(&name, &lea, &revision),
            Err(Ok(Error::StaleRevision))
        );
        // Naming the current revision makes it another call than the approved one.
        let actual = client.contacts_revision();
        assert!(client.try_add_contact(&name, &lea, &actual).is_err());
        assert!(
            fixture.log().contains("Unauthorized function call"),
            "{}",
            fixture.log()
        );
    }
    assert_eq!(client.contacts().len(), 1);
}

#[test]
fn adds_a_removed_contact_again_with_a_new_approval() {
    let fixture = Fixture::new();
    let client = fixture.client();
    let lea = Address::generate(&fixture.env);
    let mut revisions = std::vec![client.contacts_revision()];
    for change in [add, remove, add] {
        change(&fixture, "Lea", &lea);
        revisions.push(client.contacts_revision());
    }
    assert_eq!(client.contacts().len(), 2);
    revisions.sort();
    revisions.dedup();
    assert_eq!(revisions.len(), 4);
}
