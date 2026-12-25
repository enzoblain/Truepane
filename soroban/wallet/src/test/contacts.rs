use super::*;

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
        let revision = fixture.client().contacts_revision();
        fixture.approve(
            "remove_contact",
            (address.clone(), revision).into_val(&fixture.env),
            &Dialog::about(&format!("Remove contact {name}"), address),
        );
        fixture.client().remove_contact(address, &revision);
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
    assert!(client
        .try_add_contact(&fixture.string("Lea"), &lea, &1)
        .is_err());
    assert!(client.try_remove_contact(&fixture.karim, &1).is_err());
    assert_eq!(client.contacts().len(), 1);
}

#[test]
fn keeps_contact_messages_and_payments_apart() {
    let fixture = Fixture::new();
    let lea = Address::generate(&fixture.env);
    let args = (fixture.string("Lea"), lea.clone(), 1u32).into_val(&fixture.env);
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

#[test]
fn refuses_names_that_look_alike() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    add(&fixture, "William Dorn", &Address::generate(env));
    for name in [
        "Karim",
        "karim",
        "KARIM",
        "Karlm",
        "Karirn",
        "Kar im",
        "VViIIiam Dorn",
        "WilliamDom",
        "William clorn",
    ] {
        let error = refusal(&fixture, name, &Address::generate(env));
        assert_eq!(error, Some(Error::LookalikeName), "{name}");
    }
    // Allowed by the check, so stopped only by the missing approval.
    assert_eq!(refusal(&fixture, "Karima", &Address::generate(env)), None);
}

#[test]
fn refuses_names_that_are_not_simple() {
    let fixture = Fixture::new();
    for name in [
        "",
        " ",
        " Lea",
        "Lea ",
        "Lea  B",
        "Lea2",
        "L\u{e9}a",
        "\u{41b}ea",
        "Lea\"",
        "Lea\\",
        "Lea\n",
        "Seventeen letters",
        "Add contact Lea",
        "ADDC0NTACT",
        "Acld contact Lea",
        "cancel recovery",
        "Remove contact",
    ] {
        let error = refusal(&fixture, name, &Address::generate(&fixture.env));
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
        fixture.client().try_remove_contact(&stranger, &1),
        Err(Ok(Error::UnknownContact))
    );
    env.mock_all_auths();
    // Letters that never look like another one used here.
    let letters = "abcefghjknopqrstuxyz".chars();
    let names = letters
        .flat_map(|letter| [format!("{letter}a"), format!("{letter}z")])
        .take(31);
    for (revision, name) in (1..).zip(names) {
        fixture
            .client()
            .add_contact(&fixture.string(&name), &Address::generate(env), &revision);
    }
    assert_eq!(
        refusal(&fixture, "Lea", &stranger),
        Some(Error::TooManyContacts)
    );
}

#[test]
fn refuses_a_kept_approval_once_the_contacts_changed() {
    let fixture = Fixture::new();
    let env = &fixture.env;
    let client = fixture.client();
    let lea = Address::generate(env);
    let name = fixture.string("Lea");
    // The page obtains two approvals and keeps one.
    let args: Vec<Val> = (name.clone(), lea.clone(), 1u32).into_val(env);
    let message = Dialog::about("Add contact Lea", &lea);
    let kept = fixture.entry(&fixture.wallet, "add_contact", args.clone(), &message);
    fixture.approve("add_contact", args, &message);
    client.add_contact(&name, &lea, &1);
    env.mock_all_auths();
    client.remove_contact(&lea, &2);

    env.set_auths(&[kept]);
    assert_eq!(
        client.try_add_contact(&name, &lea, &1),
        Err(Ok(Error::StaleRevision))
    );
    // Naming the current revision makes it another call than the approved one.
    assert!(client.try_add_contact(&name, &lea, &3).is_err());
    assert_eq!(client.contacts().len(), 1);
}
